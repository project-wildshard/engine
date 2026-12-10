import type { DaySky } from '@wildshard/format/daySky';
import type { ToonLookRow } from '@wildshard/format/toonLook';
import type { WorldDayRow } from './worldDay';

/**
 * HOST-AUDIT HA6 (G2): the page draws the sky a `world/days` row carries. The row's `sky` is the one sky (a dome, look
 * keys in the clock's units, sky objects); the page's two sky renderers, the photo-keyed dome and the toon dome, read it
 * through this module, so a shard that edits its row sees the edit drawn.
 *
 * The format's `ha6-day-sky` repair writes the row from a look section's own clock (`look/keyed-sky`, or `look/toon`'s
 * `sky`). What the row has no field for stays in that section until the shard rebuilds on the generic sky (the format
 * says so): a keyed sky's response, curves, dome mesh, overcast ops and key file patterns, and a toon preset's lift, rim,
 * night and dusk. So each renderer's input is the look section with what the row holds laid over it, and a key's
 * leftovers come from the look's preset at the same point (else the nearest). The mapping is the repair's, read
 * backwards; where a value the look holds maps exactly onto the row's, the look's own number is kept (no rounding drift
 * on a round trip).
 *
 * Only what each renderer draws is read: a phase clock with a parametric path; a photo dome with no sky objects; a toon
 * dome with one placed mesh object as its cloud puffs; in each key, the look fields the renderer has a channel for. A
 * row asking for more (named keys, metered exposure, cloud shadow, sky textures, other objects, a key's exposure) is
 * refused by name until a renderer reads it. The clock's `mode` is the server's: the page follows the published day.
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

/** A toon preset's fields and the sky look's paths they come from; `lift`, `rim`, `sky.night` and `dusk` have none. */
const TOON_PRESET: readonly (readonly [string, string])[] = [
  ['sky.zenith', 'dome.zenith'], ['sky.horizon', 'dome.horizon'], ['sky.below', 'dome.below'], ['sky.sunGlow', 'dome.glow'],
  ['sky.cloudLit', 'clouds.lit'], ['sky.cloudShade', 'clouds.shade'],
  ['light', 'sun.colour'], ['lightI', 'sun.intensity'], ['hemiSky', 'ambient.sky'], ['hemiGround', 'ambient.ground'],
  ['hemiI', 'ambient.intensity'], ['fogNear', 'fog.near'], ['fogSun', 'fog.colour'], ['disc', 'disc.colour'],
  ['cloudShadow', 'clouds.shadow'],
];

/** The look's frame list and its presets, as plain JSON. */
function lookFrames(clock: unknown): { frames: readonly (readonly [number, string])[]; presets: Json } {
  const frames = read(clock, 'frames'), presets = read(clock, 'presets');
  return { frames: Array.isArray(frames) ? frames as (readonly [number, string])[] : [], presets: isJson(presets) ? presets : {} };
}

/** Every leaf path a key's look sets (`fog.colour`, `far` ...). */
function leaves(value: unknown, prefix = ''): string[] {
  if (!isJson(value)) return [prefix];
  return Object.entries(value).flatMap(([name, inner]) => inner === undefined ? [] : leaves(inner, prefix === '' ? name : `${prefix}.${name}`));
}

/** The look's preset a key takes its leftovers from: the look's frame at the same place in the list when it stands at
 *  the same point (an unedited row), else the frame nearest in point. */
function leftoverPreset(old: ReturnType<typeof lookFrames>, at: number, i: number): Json {
  let best = old.frames[i]?.[0] === at ? old.frames[i]?.[1] : undefined, gap = Infinity;
  if (best === undefined) for (const [point, name] of old.frames) {
    const d = Math.abs(point - at);
    if (d < gap) { gap = d; best = name; }
  }
  const base = best === undefined ? undefined : old.presets[best];
  return isJson(base) ? structuredClone(base) : {};
}

/** The keys as frames and presets: each key's look laid over the look's preset at its point (its leftovers). Keys that
 *  make the same preset share it (a renderer caps its presets). A key setting a look field the renderer has no channel
 *  for is refused by name. */
function keyedFrames(keys: readonly SkyKey[], clock: unknown, table: readonly (readonly [string, string])[], dome: 'photo' | 'toon'): { frames: [number, string][]; presets: Json } {
  if (keys.length < 2) throw new Error(`world/days sky: a ${dome} dome blends two keys or more`);
  const old = lookFrames(clock), frames: [number, string][] = [], presets: Json = {}, named = new Map<string, string>();
  const drawn = new Set(table.map(([, path]) => path));
  keys.forEach((key, i) => {
    const unread = leaves(key.look).filter(path => !drawn.has(path));
    if (unread.length > 0) throw new Error(`world/days sky: key ${String(i)} sets ${unread.join(', ')}, which a ${dome} dome does not draw yet`);
    const preset = leftoverPreset(old, key.at, i);
    for (const [field, path] of table) {
      const value = read(key.look, path);
      if (value !== undefined) write(preset, field, value);
    }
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

/** The look's own number when it maps exactly onto the row's, else the row's mapped back. */
function kept(old: unknown, row: number, forward: (value: number) => number, back: (value: number) => number): number {
  return typeof old === 'number' && forward(old) === row ? old : back(row);
}

/** The seconds a schedule's minutes add up to (the repair's `scheduleSeconds`). */
const scheduleSeconds = (row: WorldDayRow): number => row.schedule.reduce((sum, part) => sum + part.minutes * SECONDS, 0);

/** One day's length on the row's clock, in `unit` seconds: its schedule over its rate (1 when it names none, as the
 *  clock reads it); `old` is the look's own length, kept when it maps exactly. */
function dayLength(row: WorldDayRow, old: unknown, unit: number): number {
  const seconds = scheduleSeconds(row), rate = row.rate ?? 1;
  return kept(old, rate, length => seconds / (length * unit), r => seconds / r / unit);
}

/** The clock fields both renderers share, all the row's: start, schedule, picks, day share (the server clock's
 *  default when it names none) and path. */
function clockFields(row: WorldDayRow, clock: Json, dome: 'photo' | 'toon'): Json {
  const out: Json = { ...clock, start: row.start, schedule: row.schedule, fixed: row.fixed, namedPhases: row.presets,
    dayFraction: row.dayFraction ?? DAY_SHARE, sun: row.path?.sun, moon: row.path?.moon };
  // the row's named times are the page's picks too; with none, the look's old names go (the server has none either)
  if (row.times !== undefined) out['phases'] = row.times; else if (dome === 'photo') out['phases'] = {}; else delete out['phases'];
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
}

/** The shard's one `world/days` row, when it carries a sky with that dome. A sky with another dome is refused by name:
 *  the look this page draws has no renderer for it. */
export function daySkyRow(section: unknown, dome: 'photo' | 'toon'): WorldDayRow | undefined {
  const days = read(section, 'rows.days'), row = Array.isArray(days) ? days[0] as WorldDayRow | undefined : undefined;
  const kind = row?.sky?.dome.kind;
  if (kind !== undefined && kind !== dome) throw new Error(`world/days sky: a ${kind} dome is not drawn by this look's ${dome} sky`);
  return kind === dome ? row : undefined;
}

/** The photo-keyed sky (`look/keyed-sky`'s shape) a row with a photo dome stands for, over the look's leftovers.
 *  `look` is the shard's `look/keyed-sky` section; with none the row cannot be drawn yet (see above). Every photo is a
 *  packed key (its texels and horizon given, `file` the packed key); its unpacked image is still the look's (its
 *  `keyFiles` over the look key's image id), so a photo the look does not name, or one not packed, is refused. */
export function photoSkyInput(row: WorldDayRow, look: unknown): Json {
  const sky = row.sky;
  if (sky?.dome.kind !== 'photo') throw new Error('world/days sky: not a photo dome');
  if (!isJson(look)) throw new Error('world/days sky: a photo dome still needs look/keyed-sky for its response, curves, dome mesh and overcast');
  refuseUnread(row, sky, 'photo');
  if (sky.objects !== undefined) throw new Error('world/days sky: a photo dome does not draw objects yet');
  const out = clockFields(row, look, 'photo'), oldKeys = isJson(look['keys']) ? look['keys'] : {}, keys: Json = {}, packed: Json = {};
  for (const photo of sky.dome.photos) {
    const old = oldKeys[photo.id];
    if (photo.width === undefined || photo.height === undefined || photo.horizon === undefined) {
      throw new Error(`world/days sky: photo ${photo.id} is not packed (width, height, horizon); unpacked photos are not drawn yet`);
    }
    if (old === undefined) throw new Error(`world/days sky: photo ${photo.id} has no unpacked image in look/keyed-sky`);
    keys[photo.id] = {
      id: read(old, 'id'),
      sunU: kept(read(old, 'sunU'), photo.sunAzimuth, u => u * TURN, az => az / TURN),
      sunEl: photo.sunElevation,
      paint: photo.paint ?? 0,
    };
    packed[photo.id] = { file: photo.file, width: photo.width, height: photo.height, horizon: photo.horizon };
  }
  const moon = sky.dome.moon ?? look['moonKey'];
  if (typeof moon !== 'string' || keys[moon] === undefined) throw new Error('world/days sky: a photo dome\'s moon names none of its photos');
  return { ...out, keys, packedKeys: packed, moonKey: moon, cycleMinutes: dayLength(row, look['cycleMinutes'], SECONDS),
    ...keyedFrames(sky.keys, look, KEYED_PRESET, 'photo') };
}

/** The toon sky a row with a toon dome stands for, over the toon look's own `sky` (its leftovers). Its one object is
 *  the cloud puffs: a placed, lit mesh, each row seven numbers (place, size, three channels). */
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
  const clock = { ...clockFields(row, sky.day, 'toon'), ...keyedFrames(day.keys, sky.day, TOON_PRESET, 'toon') };
  return {
    ...sky, day: clock as unknown as ToonSky['day'], cycleSeconds: dayLength(row, sky.cycleSeconds, 1),
    dome: { ...sky.dome, look: day.dome.graph ?? sky.dome.look, radius: day.dome.radius ?? sky.dome.radius },
    clouds: { ...sky.clouds, look: puffs.model, puffs: puffs.placed as unknown as ToonSky['clouds']['puffs'] },
  };
}
