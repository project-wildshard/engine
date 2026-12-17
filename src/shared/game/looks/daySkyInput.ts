import type { DaySky } from '@wildshard/format/daySky';
import { PHOTO_DOME_DEFAULTS, TOON_DOME_DEFAULTS } from '@wildshard/format/daySkyDefaults';
import { skyLeftovers } from '@wildshard/format/daySkyLeftovers';
import type { ToonLookRow } from '@wildshard/format/toonLook';
import type { ShardFolder } from '../shardfile/shardFolder';
import type { WorldDayRow } from './worldDay';

/**
 * HOST-AUDIT HA6 (G2): the page draws the sky a `world/days` row carries. The row's `sky` is the one sky (a dome, look
 * keys in the clock's units, the blend curves, sky objects); the page's two sky renderers, the photo-keyed dome and the
 * toon dome, read it through this module, so a shard that edits its row sees the edit drawn.
 *
 * The row holds everything the old look sections did, once the format's `ha6-sky-leftovers` repair has filled it: the
 * curves, a toon key's lift, rim, night and dusk, each photo's unpacked image and gain map (when the shard ships them), the
 * photo dome's radius.
 * What only a renderer's tuning is (texture sizes, resident keys, overcast ops, the dome's mesh, the light's base, the
 * moon disc) is that dome kind's default (`@wildshard/format/daySkyDefaults`). So neither renderer reads
 * `look/keyed-sky` or `look/toon`'s `sky.day` any more; the toon look keeps its own dome, clouds and channels (HA7).
 *
 * Only what each renderer draws is read: a phase clock with a parametric path; a photo dome with no sky objects; a toon
 * dome with one placed mesh object as its cloud puffs; in each key, the look fields the renderer has a channel for, all
 * of them (a preset has no default). A row asking for more (named keys, metered exposure, cloud shadow, sky textures,
 * other objects, a key's exposure) is refused by name until a renderer reads it. The clock's `mode` is the server's:
 * the page follows the published day.
 */

type Json = Record<string, unknown>;
type SkyKey = DaySky['keys'][number];
type ToonSky = ToonLookRow['sky'];

const TURN = 360;
const SECONDS = 60;
/** A toon cloud puff's numbers: x, y, z, size and three channels. */
const PUFF = 7;
/** A clock's day share when its row names none (the server clock's default). */
const DAY_SHARE = 20 / 24;

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A dotted path's value. */
function read(source: unknown, path: string): unknown {
  let at: unknown = source;
  for (const part of path.split('.')) at = isJson(at) ? at[part] : undefined;
  return at;
}

/** A dotted path set, its parents made as needed. */
function write(target: Json, path: string, value: unknown): void {
  const parts = path.split('.'), last = parts.pop() ?? '';
  let at = target;
  for (const part of parts) {
    const next = at[part];
    at = isJson(next) ? next : (at[part] = {});
  }
  at[last] = value;
}

/** A keyed sky preset's fields and the sky look's paths they come from (the repair's `lookOf`, read backwards). */
const KEYED_PRESET: readonly (readonly [string, string])[] = [
  ['bg', 'background'], ['env', 'environment'], ['light', 'sun.colour'], ['lightI', 'sun.intensity'],
  ['hemiSky', 'ambient.sky'], ['hemiGround', 'ambient.ground'], ['hemiI', 'ambient.intensity'],
  ['glow', 'dome.glow'], ['fogSun', 'fog.colour'], ['fogDist', 'fog.density'], ['fogHeight', 'fog.height'],
  ['vol', 'haze.amount'], ['volColor', 'haze.colour'], ['rays', 'haze.rays'],
  ['disc', 'disc.colour'], ['halo', 'disc.halo'], ['haloO', 'disc.haloOpacity'],
  ['cloudSun', 'clouds.sun'], ['cloudLit', 'clouds.lit'], ['cloudA', 'clouds.cover'],
  ['far', 'far'], ['lamps', 'lamps'], ['sat', 'saturation'],
];

/** A toon preset's fields and the sky look's paths they come from. */
const TOON_PRESET: readonly (readonly [string, string])[] = [
  ['sky.zenith', 'dome.zenith'], ['sky.horizon', 'dome.horizon'], ['sky.below', 'dome.below'], ['sky.sunGlow', 'dome.glow'],
  ['sky.cloudLit', 'clouds.lit'], ['sky.cloudShade', 'clouds.shade'], ['sky.night', 'night'], ['lift', 'lift'], ['rim', 'rim'], ['dusk', 'dusk'],
  ['light', 'sun.colour'], ['lightI', 'sun.intensity'], ['hemiSky', 'ambient.sky'], ['hemiGround', 'ambient.ground'],
  ['hemiI', 'ambient.intensity'], ['fogNear', 'fog.near'], ['fogSun', 'fog.colour'], ['disc', 'disc.colour'],
  ['cloudShadow', 'clouds.shadow'],
];

/** Every leaf path a key's look sets (`fog.colour`, `far` ...). */
function leaves(value: unknown, prefix = ''): string[] {
  if (!isJson(value)) return [prefix];
  return Object.entries(value).flatMap(([name, inner]) => inner === undefined ? [] : leaves(inner, prefix === '' ? name : `${prefix}.${name}`));
}

/** The keys as frames and presets: each key's look in the renderer's preset fields, every one of them set. Keys that
 *  make the same preset share it (a renderer caps its presets). A key setting a look field the renderer has no channel
 *  for, or lacking one it needs, is refused by name. */
function keyedFrames(keys: readonly SkyKey[], table: readonly (readonly [string, string])[], dome: 'photo' | 'toon'): { frames: [number, string][]; presets: Json } {
  if (keys.length < 2) throw new Error(`world/days sky: a ${dome} dome blends two keys or more`);
  const frames: [number, string][] = [], presets: Json = {}, named = new Map<string, string>();
  const drawn = new Set(table.map(([, path]) => path));
  keys.forEach((key, i) => {
    const unread = leaves(key.look).filter(path => !drawn.has(path));
    if (unread.length > 0) throw new Error(`world/days sky: key ${String(i)} sets ${unread.join(', ')}, which a ${dome} dome does not draw yet`);
    const missing = table.filter(([, path]) => read(key.look, path) === undefined).map(([, path]) => path);
    if (missing.length > 0) throw new Error(`world/days sky: key ${String(i)} lacks ${missing.join(', ')}, which a ${dome} dome draws`);
    const preset: Json = {};
    for (const [field, path] of table) write(preset, field, read(key.look, path));
    if (dome === 'photo') {
      if (key.photo === undefined) throw new Error(`world/days sky: key ${String(i)} names no photo`);
      preset['key'] = key.photo;
    }
    const text = JSON.stringify(preset);
    let name = named.get(text);
    if (name === undefined) { name = `key.${String(named.size)}`; named.set(text, name); presets[name] = preset; }
    frames.push([key.at, name]);
  });
  return { frames, presets };
}

/** The seconds a schedule's minutes add up to (the repair's `scheduleSeconds`). */
const scheduleSeconds = (row: WorldDayRow): number => row.schedule.reduce((sum, part) => sum + part.minutes * SECONDS, 0);

/** One day's length on the row's clock, in `unit` seconds: its schedule over its rate (1 when it names none, as the
 *  clock reads it). */
function dayLength(row: WorldDayRow, unit: number): number {
  return scheduleSeconds(row) / (row.rate ?? 1) / unit;
}

/** The clock fields both renderers share, all the row's: start, schedule, picks, day share (the server clock's
 *  default when it names none) and path. */
function clockFields(row: WorldDayRow, dome: 'photo' | 'toon'): Json {
  const out: Json = { start: row.start, schedule: row.schedule, fixed: row.fixed, namedPhases: row.presets,
    dayFraction: row.dayFraction ?? DAY_SHARE, sun: row.path?.sun, moon: row.path?.moon };
  // the row's named times are the page's picks too; with none, the look's old names go (the server has none either)
  if (row.times !== undefined) out['phases'] = row.times; else if (dome === 'photo') out['phases'] = {};
  return out;
}

/** What neither renderer draws yet, refused by name: the sky's named keys, metered exposure, cloud shadow and
 *  textures; an hour clock (both run a phase clock); a frozen rate; a clock with no parametric sun and moon `path`. */
function refuseUnread(row: WorldDayRow, sky: DaySky, dome: 'photo' | 'toon'): void {
  const unread = [sky.named === undefined ? '' : 'named', sky.exposure === undefined || sky.exposure.kind === 'fixed' ? '' : 'exposure',
    sky.cloudShadow === undefined ? '' : 'cloudShadow', sky.textures === undefined ? '' : 'textures'].filter(Boolean);
  if (unread.length > 0) throw new Error(`world/days sky: a ${dome} dome does not draw ${unread.join(', ')} yet`);
  if (row.units !== 'phase') throw new Error(`world/days sky: a ${dome} dome runs a phase clock (units 'phase')`);
  if (row.rate === 0) throw new Error(`world/days sky: a ${dome} dome does not draw a frozen rate yet (mode 'fixed' holds a clock)`);
  if (row.path?.moon === undefined) throw new Error(`world/days sky: a ${dome} dome draws its sun and moon from the row's path (sun and moon)`);
  if (sky.curves === undefined) throw new Error(`world/days sky: a ${dome} dome draws its night and fade from the row's sky.curves`);
}

/** The curves a photo dome needs, every one: night (no eve), fade, dusk by the sun's height, dawn, night shadow. */
function photoCurves(sky: DaySky): Json {
  const c = sky.curves;
  if (c === undefined || c.dusk === undefined || c.dawn === undefined || c.nightShadow === undefined || c.night.eve !== undefined) {
    throw new Error('world/days sky: a photo dome draws sky.curves night (no eve), fade, dusk, dawn and nightShadow');
  }
  return { night: { rise: c.night.rise, fall: c.night.fall }, fade: c.fade, dusk: c.dusk, dawn: c.dawn, nightShadow: c.nightShadow };
}

/** The look sections the leftovers repair reads. */
const LOOKS = ['look/keyed-sky'] as const; // HA7's delete (lane ha7-5): no look/toon

/** The product's `world/days` section with the format's `ha6-sky-leftovers` repair applied in memory: a product cooked
 *  before that repair (an older pin) still holds its leftovers only in its look section. A repaired one comes back as
 *  it is. */
export function daySectionWithLeftovers(product: Pick<ShardFolder, 'has' | 'section'>): unknown {
  const sections = new Map<string, unknown>([['world/days', structuredClone(product.section('world/days'))]]);
  for (const name of LOOKS) if (product.has(name)) sections.set(name, product.section(name));
  const shard = { index: {}, sections, mounts: new Map<string, unknown>() };
  if (skyLeftovers.repairs?.(shard) === true) skyLeftovers.apply(shard);
  return sections.get('world/days');
}

/** The shard's one `world/days` row, when it carries a sky with that dome. A sky with another dome is refused by name:
 *  the look this page draws has no renderer for it. */
export function daySkyRow(section: unknown, dome: 'photo' | 'toon'): WorldDayRow | undefined {
  const days = read(section, 'rows.days'), row = Array.isArray(days) ? days[0] as WorldDayRow | undefined : undefined;
  const kind = row?.sky?.dome.kind;
  if (kind !== undefined && kind !== dome) throw new Error(`world/days sky: a ${kind} dome is not drawn by this look's ${dome} sky`);
  return kind === dome ? row : undefined;
}

/** A photo key's two files: its unpacked colour image and that image's gain map. */
export interface PhotoKeyFiles { readonly color: string; readonly gain: string }

/** The keyed sky's file pattern a drawn photo sky carries: each key's `id` is its photo id, and the renderer takes the
 *  files from `photoKeyFiles`, never from this pattern. */
const BY_PHOTO = { color: '{id}', gain: '{id}' } as const;

/** Each photo's unpacked image and gain map, by photo id, for the photos that name them. A packed photo may name
 *  neither: `file` is its packed key, and it draws from that on every page (`photosUnpacked`). A photo naming one of
 *  the pair without the other is refused by name. */
export function photoKeyFiles(row: WorldDayRow): Readonly<Record<string, PhotoKeyFiles>> {
  const sky = row.sky;
  if (sky?.dome.kind !== 'photo') throw new Error('world/days sky: not a photo dome');
  return Object.fromEntries(sky.dome.photos.flatMap((photo): [string, PhotoKeyFiles][] => {
    if ((photo.image === undefined) !== (photo.gain === undefined)) throw new Error(`world/days sky: photo ${photo.id} names its unpacked image or gain map without the other`);
    return photo.image === undefined || photo.gain === undefined ? [] : [[photo.id, { color: photo.image, gain: photo.gain }]];
  }));
}

/** Whether every photo names its unpacked image and gain map. When one does not, a page that would decode the unpacked
 *  images (no page-mode trim) draws every key from its packed key instead: a shard that ships only packed keys names
 *  no image it does not ship. */
export function photosUnpacked(row: WorldDayRow): boolean {
  const files = photoKeyFiles(row), sky = row.sky;
  return sky?.dome.kind === 'photo' && sky.dome.photos.every(photo => files[photo.id] !== undefined);
}

/** The photo-keyed sky (`look/keyed-sky`'s shape) a row with a photo dome stands for: the clock, keys, curves, packed
 *  keys and radius the row's, the response, overcast ops and dome mesh the photo dome's defaults. Every photo is a
 *  packed key (its texels and horizon given, `file` the packed key), with or without its unpacked image
 *  (`photoKeyFiles`). */
export function photoSkyInput(row: WorldDayRow): Json {
  const sky = row.sky;
  if (sky?.dome.kind !== 'photo') throw new Error('world/days sky: not a photo dome');
  refuseUnread(row, sky, 'photo');
  if (sky.objects !== undefined) throw new Error('world/days sky: a photo dome does not draw objects yet');
  photoKeyFiles(row);
  const keys: Json = {}, packed: Json = {}, base = structuredClone(PHOTO_DOME_DEFAULTS);
  for (const photo of sky.dome.photos) {
    if (photo.width === undefined || photo.height === undefined || photo.horizon === undefined) {
      throw new Error(`world/days sky: photo ${photo.id} is not packed (width, height, horizon); unpacked photos are not drawn yet`);
    }
    keys[photo.id] = { id: photo.id, sunU: photo.sunAzimuth / TURN, sunEl: photo.sunElevation, paint: photo.paint ?? 0 };
    packed[photo.id] = { file: photo.file, width: photo.width, height: photo.height, horizon: photo.horizon };
  }
  const moon = sky.dome.moon;
  if (moon === undefined || keys[moon] === undefined) throw new Error('world/days sky: a photo dome\'s moon names none of its photos');
  return { ...clockFields(row, 'photo'), ...photoCurves(sky), response: base.response, overcast: base.overcast,
    dome: { ...base.dome, radius: sky.dome.radius ?? base.dome.radius }, keyFiles: { ...BY_PHOTO },
    keys, packedKeys: packed, moonKey: moon, cycleMinutes: dayLength(row, SECONDS), ...keyedFrames(sky.keys, KEYED_PRESET, 'photo') };
}

/** The toon sky a row with a toon dome stands for: the toon look's own `sky` (dome, clouds, channels) with its day the
 *  row's clock, keys and curves over the toon dome's defaults. Its one object is the cloud puffs: a placed, lit mesh,
 *  each row seven numbers (place, size, three channels). */
export function toonSkyOf(row: WorldDayRow, sky: ToonSky): ToonSky {
  const day = row.sky;
  if (day?.dome.kind !== 'toon') throw new Error('world/days sky: not a toon dome');
  refuseUnread(row, day, 'toon');
  // the look's numeric channels target its own dome and cloud graphs, so those stay the look's until the channels move
  if (day.dome.graph !== undefined && day.dome.graph !== sky.dome.look) throw new Error('world/days sky: a toon dome\'s graph is the look\'s own until its channels move');
  const objects = day.objects ?? [], puffs = objects[0];
  if (objects.length !== 1 || puffs === undefined || puffs.kind !== 'mesh' || puffs.placed === undefined || !puffs.lit
    || puffs.drift !== undefined || puffs.phases !== undefined || puffs.cycle !== undefined || puffs.rise !== undefined
    || puffs.placed.some(place => place.length !== PUFF)) {
    throw new Error('world/days sky: a toon dome draws one placed, lit mesh object of seven-number rows (its cloud puffs), nothing more yet');
  }
  if (puffs.model !== sky.clouds.look) throw new Error('world/days sky: a toon dome\'s cloud model is the look\'s own until its channels move');
  const curves = day.curves;
  if (curves === undefined) throw new Error('world/days sky: a toon dome draws its night and fade from the row\'s sky.curves');
  const clock = { ...clockFields(row, 'toon'), ...structuredClone(TOON_DOME_DEFAULTS), night: curves.night, fade: curves.fade,
    ...(curves.dusk === undefined ? {} : { dusk: curves.dusk }), ...(curves.dawn === undefined ? {} : { dawn: curves.dawn }),
    ...keyedFrames(day.keys, TOON_PRESET, 'toon') };
  return {
    ...sky, day: clock as unknown as NonNullable<ToonSky['day']>, cycleSeconds: dayLength(row, 1),
    dome: { ...sky.dome, look: day.dome.graph ?? sky.dome.look, radius: day.dome.radius ?? sky.dome.radius },
    clouds: { ...sky.clouds, look: puffs.model, puffs: puffs.placed as unknown as ToonSky['clouds']['puffs'] },
  };
}

/** A toon sky with its day and its length. */
export type ToonSkyDay = ToonSky & { readonly day: NonNullable<ToonSky['day']>; readonly cycleSeconds: NonNullable<ToonSky['cycleSeconds']> };
/** HOST-AUDIT HA6 (G2, format 0.110: the toon look's `sky.day` and `sky.cycleSeconds` may leave for the row): the toon
 *  look's sky with its own day and length, else the first `world/days` row's (`toonSkyOf`, as the page draws it). A sky
 *  with neither is refused by name. */
export function toonSkyDay(sky: ToonSky, row: WorldDayRow | undefined): ToonSkyDay {
  // read loosely: the pinned format may still say every toon sky names its day
  const own: { readonly day?: ToonSky['day']; readonly cycleSeconds?: ToonSky['cycleSeconds'] } = sky;
  const filled = own.day !== undefined && own.cycleSeconds !== undefined ? sky : row === undefined ? undefined : toonSkyOf(row, sky);
  const day = (filled as { readonly day?: ToonSky['day'] } | undefined)?.day, cycle = (filled as { readonly cycleSeconds?: ToonSky['cycleSeconds'] } | undefined)?.cycleSeconds;
  if (filled === undefined || day === undefined || cycle === undefined) throw new Error('look/toon names no sky.day or sky.cycleSeconds, and the shard has no world/days toon row');
  return { ...filled, day, cycleSeconds: cycle };
}
