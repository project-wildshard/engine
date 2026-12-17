// HOST-AUDIT HA6 (G2): the page draws the sky a `world/days` row carries. The format's `ha6-day-sky` and
// `ha6-sky-leftovers` repairs fill the row from a look's own sky (a photo-keyed sky's, a toon sky's), so on every pinned
// product with such a look, the input each sky renderer reads from the repaired row and its dome's defaults alone (no
// look section) must be the look it read before: every clock field, curve, key, packed key, frame and preset value, and
// each key's files. Frames name their presets afresh (`key.<i>`), so frames are compared by the preset each one shows;
// a key's photo id stands for its image id (its files come by photo), and a number the row holds in other units (a
// key's sun turn, the day's length) is compared to 1e-9. Then an edit to the row reaches the drawn input.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseKeyedSky, type KeyedSkyStyle } from '@wildshard/format/keyedSky';
import { keyedSkyDaySpec } from '../src/shared/game/looks/keyedSkyClock';
import { parseToonLook } from '@wildshard/format/toonLook';
import { daySectionWithLeftovers, daySkyRow, photoKeyFiles, photoSkyInput, photosUnpacked, toonSkyDay, toonSkyOf } from '../src/shared/game/looks/daySkyInput';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { FROZEN_TOON, frozenToon } from './fixtures/frozenToon';

interface PinRow { readonly slug: string }
interface Framed { readonly frames: readonly (readonly [number, string])[]; readonly presets: Readonly<Record<string, unknown>> }
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const repairs = ['ha6-day-sky', 'ha6-sky-leftovers'].map(id => FORMAT_MIGRATIONS.find(step => step.id === id));
/** The repaired row's dome, so each look asks only for its own. */
const domeOf = (section: unknown): string | undefined => (section as { rows?: { days?: { sky?: { dome: { kind: string } } }[] } } | undefined)?.rows?.days?.[0]?.sky?.dome.kind;
/** The row with that dome, when the product's row has one. */
const rowWith = (section: unknown, dome: 'photo' | 'toon'): ReturnType<typeof daySkyRow> => domeOf(section) === dome ? daySkyRow(section, dome) : undefined;
const READS = ['look/toon', 'look/keyed-sky', 'look/painted', 'world/days'] as const;
/** Pine's photo row as the look a pin cooked before the repair held: since r31 (lane pine-r2) no pin carries a photo-keyed
 *  look, so the photo half of these proofs repairs the look Pine's own pinned row draws (no checked-in snapshot, J507). */
function frozenLook(): Map<string, unknown> {
  const path = join(builtFolder('pine-hollow'), 'sections/world/days.json'), row = existsSync(path) ? rowWith(read(path), 'photo') : undefined;
  if (row === undefined) throw new Error('pine-hollow ships no world/days photo row');
  return new Map<string, unknown>([['look/keyed-sky', photoSkyInput(row)], ['world/days', { rows: { days: [] } }]]);
}
const FROZEN = 'pine-hollow (the look its row draws)';
/** Driftwood's toon look the same way: since r28 (`looks` on, lane f114-pins) no pin carries `look/toon`, so the toon half
 *  repairs the look Driftwood's rows draw, with its own day (test/fixtures/frozenToon.ts). */
const frozenToonLook = (): Map<string, unknown> => new Map<string, unknown>([['look/toon', frozenToon().own], ['world/days', { rows: { days: [] } }]]);

/** A clock with its frames as (point, preset) pairs, so preset names drop out. */
function framed<T extends Framed>(clock: T): Omit<T, 'frames' | 'presets'> & { shown: unknown[] } {
  const { frames, presets, ...rest } = clock;
  return { ...rest, shown: frames.map(([at, name]) => [at, presets[name]]) };
}

/** A number held in other units on the row, to 1e-9. */
const near = (value: number): number => Math.round(value * 1e9) / 1e9;

/** A keyed sky with its keys' image ids, file pattern and dome mesh name left out (the row names its files per photo),
 *  and the numbers the row holds in other units rounded. */
function photoShape(style: KeyedSkyStyle): unknown {
  const { keyFiles: _files, dome, keys, cycleMinutes, ...rest } = style;
  return { ...framed(rest), dome: { radius: dome.radius, segments: dome.segments }, cycleMinutes: near(cycleMinutes),
    keys: Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, { sunU: near(key.sunU), sunEl: key.sunEl, paint: key.paint }])) };
}

/** Each pinned product's repaired sections, when it has a look sky the repair reads. */
function repairedPins(): { slug: string; all: Map<string, unknown> }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  const pinned = pins.flatMap(pin => {
    const folder = builtFolder(pin.slug), all = new Map<string, unknown>();
    if (!existsSync(join(folder, 'sections'))) return [];
    for (const name of READS) { const path = join(folder, 'sections', `${name}.json`); if (existsSync(path)) all.set(name, read(path)); }
    if (!all.has('look/keyed-sky') && !all.has('look/toon')) return [];
    const shard = { index: read(join(folder, 'shard.json')) as Record<string, unknown>, sections: all, mounts: new Map<string, unknown>() };
    for (const repair of repairs) if (repair?.repairs?.(shard) === true) repair.apply(shard);
    return [{ slug: pin.slug, all }];
  });
  const frozen = [{ slug: FROZEN, all: frozenLook() }, { slug: FROZEN_TOON, all: frozenToonLook() }];
  for (const { all } of frozen) {
    const shard = { index: {}, sections: all, mounts: new Map<string, unknown>() };
    for (const repair of repairs) if (repair?.repairs?.(shard) === true) repair.apply(shard);
  }
  return [...pinned, ...frozen];
}

test('a repaired world/days sky draws the look it came from (HA6)', () => {
  expect(repairs.every(step => step !== undefined)).toBe(true);
  const checked: string[] = [];
  for (const { slug, all } of repairedPins()) {
    const days = all.get('world/days');
    const photo = rowWith(days, 'photo'), toon = rowWith(days, 'toon');
    if (photo !== undefined) {
      const look = parseKeyedSky(all.get('look/keyed-sky')), drawn = parseKeyedSky(photoSkyInput(photo)), files = photoKeyFiles(photo);
      expect(photoShape(drawn), slug).toEqual(photoShape(look));
      expect(files, slug).toEqual(Object.fromEntries(Object.entries(look.keys).map(([id, key]) => [id,
        { color: look.keyFiles.color.replaceAll('{id}', key.id), gain: look.keyFiles.gain.replaceAll('{id}', key.id) }])));
      checked.push(slug);
    }
    if (toon !== undefined) {
      const row = parseToonLook(all.get('look/toon')), drawn = parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) });
      const a = toonSkyDay(drawn.sky, undefined), b = toonSkyDay(row.sky, undefined);
      expect({ ...drawn.sky, day: framed(a.day), cycleSeconds: near(a.cycleSeconds) }, slug)
        .toEqual({ ...row.sky, day: framed(b.day), cycleSeconds: near(b.cycleSeconds) });
      checked.push(slug);
    }
  }
  // The keyed-sky pin and the toon pin both draw from their row
  expect(checked.length).toBeGreaterThanOrEqual(2);
});

test('an edit to the row reaches the drawn sky (HA6)', () => {
  const pins = repairedPins();
  const keyed = pins.find(pin => rowWith(pin.all.get('world/days'), 'photo') !== undefined);
  const toonPin = pins.find(pin => rowWith(pin.all.get('world/days'), 'toon') !== undefined);
  expect(keyed).toBeDefined(); expect(toonPin).toBeDefined();
  if (keyed === undefined || toonPin === undefined) return;

  const photo = structuredClone(rowWith(keyed.all.get('world/days'), 'photo'));
  if (photo?.sky?.dome.kind !== 'photo') throw new Error('no photo dome');
  const first = photo.sky.keys[0];
  if (first === undefined) throw new Error('no key');
  first.look = { ...first.look, sun: { colour: 0x123456, intensity: 7 } };
  photo.start = 0.3;
  photo.sky.dome.photos[0] = { ...photo.sky.dome.photos[0]!, sunAzimuth: 90 };
  const style: KeyedSkyStyle = parseKeyedSky(photoSkyInput(photo));
  const shown = style.presets[style.frames[0]![1]]!;
  expect([shown.light, shown.lightI, style.start]).toEqual([0x123456, 7, 0.3]);
  expect(style.keys[photo.sky.dome.photos[0]!.id]?.sunU).toBe(0.25);

  const toon = structuredClone(rowWith(toonPin.all.get('world/days'), 'toon'));
  if (toon?.sky?.dome.kind !== 'toon') throw new Error('no toon dome');
  toon.sky.keys[0]!.look = { ...toon.sky.keys[0]!.look, dome: { ...toon.sky.keys[0]!.look.dome, zenith: [0.1, 0.2, 0.3] } };
  toon.sky.dome = { ...toon.sky.dome, radius: 1234 };
  const row = parseToonLook(toonPin.all.get('look/toon')), sky = toonSkyDay(parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) }).sky, undefined);
  expect(sky.day.presets[sky.day.frames[0]![1]]!.sky.zenith).toEqual([0.1, 0.2, 0.3]);
  expect(sky.dome.radius).toBe(1234);
});

test('a sky part no renderer draws is refused by name (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'photo') !== undefined);
  const photo = structuredClone(pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'photo'));
  if (pin === undefined || photo?.sky === undefined) throw new Error('no photo pin');
  photo.sky.cloudShadow = { strength: 0.5, scale: 100, speed: 1 };
  expect(() => photoSkyInput(photo)).toThrow(/cloudShadow/);
  delete photo.sky.cloudShadow;
  const refused = (edit: (row: NonNullable<typeof photo>) => void, why: RegExp): void => {
    const row = structuredClone(photo);
    edit(row);
    expect(() => photoSkyInput(row)).toThrow(why);
  };
  refused(row => { delete row.sky!.curves; }, /sky\.curves/);
  refused(row => { delete row.sky!.curves!.dawn; }, /dawn/);
  refused(row => { if (row.sky?.dome.kind === 'photo') delete row.sky.dome.photos[0]!.image; }, /unpacked image or gain map without the other/);
  refused(row => { if (row.sky?.dome.kind === 'photo') delete row.sky.dome.photos[0]!.gain; }, /unpacked image or gain map without the other/);
  refused(row => { const look = row.sky!.keys[0]!.look; delete look.far; }, /key 0 lacks far/);
  refused(row => { row.sky!.keys[0]!.look = { ...row.sky!.keys[0]!.look, exposure: 1 }; }, /key 0 sets exposure/);
  refused(row => { row.rate = 0; }, /frozen rate/);
  refused(row => { row.units = 'hour'; }, /phase clock/);
  refused(row => { delete row.path; }, /path/);
  refused(row => { if (row.sky?.dome.kind === 'photo') row.sky.dome.moon = 'nowhere'; }, /moon/);
  refused(row => { if (row.sky?.dome.kind === 'photo') delete row.sky.dome.photos[0]!.width; }, /not packed/);
  refused(row => { delete row.path!.moon; }, /path/);
});

test('a packed photo that names no unpacked image draws from its packed key (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'photo') !== undefined);
  const photo = structuredClone(pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'photo'));
  if (pin === undefined || photo?.sky?.dome.kind !== 'photo') throw new Error('no photo pin');
  expect(photosUnpacked(photo)).toBe(true);
  const packed = structuredClone(photo);
  if (packed.sky?.dome.kind !== 'photo') throw new Error('no photo dome');
  // a shard that ships only its packed keys names neither file; the drawn sky is the same, and the page decodes packed
  for (const row of packed.sky.dome.photos) { delete row.image; delete row.gain; }
  expect(photoKeyFiles(packed)).toEqual({});
  expect(photosUnpacked(packed)).toBe(false);
  expect(photoShape(parseKeyedSky(photoSkyInput(packed)))).toEqual(photoShape(parseKeyedSky(photoSkyInput(photo))));
  // one photo without them is enough for the page to draw every key packed
  const mixed = structuredClone(photo);
  if (mixed.sky?.dome.kind !== 'photo') throw new Error('no photo dome');
  delete mixed.sky.dome.photos[0]!.image; delete mixed.sky.dome.photos[0]!.gain;
  expect(Object.keys(photoKeyFiles(mixed))).toHaveLength(photo.sky.dome.photos.length - 1);
  expect(photosUnpacked(mixed)).toBe(false);
});

test('a photo row with no look left lends the server clock the look\'s light curves (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'photo') !== undefined);
  const photo = pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'photo');
  if (pin === undefined || photo === undefined) throw new Error('no photo pin');
  // the server's clock (nativeAssembly `sectionWorld`) reads these once the look is gone: night, dusk, dawn and lamps at
  // every phase must be the look's, or a creature that reads the night acts otherwise
  const look = keyedSkyDaySpec(pin.all.get('look/keyed-sky')).curves, row = keyedSkyDaySpec(photoSkyInput(photo)).curves;
  if (look === undefined || row === undefined) throw new Error('no curves');
  const phases = Array.from({ length: 401 }, (_, i) => i / 400);
  for (const name of ['night', 'dusk', 'dawn', 'lamps'] as const) {
    expect(phases.map(p => near(row[name](p))), name).toEqual(phases.map(p => near(look[name](p))));
  }
});

test('keys that make one preset share it, and a dome the look cannot draw is refused (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'toon') !== undefined);
  const toon = structuredClone(pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'toon'));
  if (pin === undefined || toon?.sky === undefined) throw new Error('no toon pin');
  const row = parseToonLook(pin.all.get('look/toon')), one = toon.sky.keys[0]!;
  // 65 keys at one look: one preset (the renderer caps them at 64)
  toon.sky.keys = Array.from({ length: 65 }, (_, i) => ({ ...one, at: i / 64 }));
  const sky = toonSkyDay(parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) }).sky, undefined);
  expect(Object.keys(sky.day.presets).length).toBeLessThanOrEqual(Object.keys(toonSkyDay(row.sky, undefined).day.presets).length);
  const lone = structuredClone(toon);
  lone.sky!.keys = [one];
  expect(() => toonSkyOf(lone, row.sky)).toThrow(/two keys/);
  const regraphed = structuredClone(toon);
  if (regraphed.sky?.dome.kind === 'toon') regraphed.sky.dome.graph = 'another.graph';
  expect(() => toonSkyOf(regraphed, row.sky)).toThrow(/graph is the look's own/);
  const section = { rows: { days: [toon] } };
  expect(() => daySkyRow(section, 'photo')).toThrow(/toon dome is not drawn/);
  expect(daySkyRow({ rows: { days: [] } }, 'photo')).toBeUndefined();
});

test('a pin cooked before the leftovers repair gets it in memory, while its look is there (HA6)', () => {
  const first = FORMAT_MIGRATIONS.find(step => step.id === 'ha6-day-sky');
  let drawn = 0;
  const products = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards.map(pin => {
    const folder = builtFolder(pin.slug), all = new Map<string, unknown>();
    if (existsSync(join(folder, 'sections')))
      for (const name of READS) { const path = join(folder, 'sections', `${name}.json`); if (existsSync(path)) all.set(name, read(path)); }
    return { slug: pin.slug, all };
  });
  // HA7's delete (lane ha7-5): the repair reads no look/toon, so the frozen toon look stands no row here
  for (const pin of [...products, { slug: FROZEN, all: frozenLook() }]) {
    const all = pin.all;
    if (!all.has('look/keyed-sky') && !all.has('look/toon')) continue;
    const shard = { index: {}, sections: all, mounts: new Map<string, unknown>() };
    if (first?.repairs?.(shard) === true) first.apply(shard);
    const before = structuredClone(all.get('world/days'));
    const product = { has: (name: string) => all.has(name), section: (name: string) => all.get(name) } as unknown as Pick<ShardFolder, 'has' | 'section'>;
    const days = daySectionWithLeftovers(product), photo = rowWith(days, 'photo'), toon = rowWith(days, 'toon');
    if (photo !== undefined) { expect(() => photoSkyInput(photo), pin.slug).not.toThrow(); drawn++; }
    if (toon !== undefined) { const row = parseToonLook(all.get('look/toon')); expect(() => toonSkyOf(toon, row.sky), pin.slug).not.toThrow(); drawn++; }
    // the product's own section is never edited
    expect(all.get('world/days'), pin.slug).toEqual(before);
  }
  expect(drawn).toBeGreaterThanOrEqual(1); // the photo look; the toon one went with look/toon
});

test('Pine\'s pinned world/days sky comes back from the repair of the look it draws, photo for photo (HA6, lane pine-r2)', () => {
  // Pine r31 (0.0.30) builds its row with the same repair from its look; the photos come in key order there, by id here.
  // The drawn look names each photo's files by id (photoKeyFiles holds them), so they are compared apart.
  const shipped = rowWith(read(join(builtFolder('pine-hollow'), 'sections/world/days.json')), 'photo');
  const repaired = rowWith(repairedPins().find(pin => pin.slug === FROZEN)?.all.get('world/days'), 'photo');
  expect(shipped).toBeDefined(); expect(repaired).toBeDefined();
  const byId = (row: typeof shipped): unknown => {
    const copy = structuredClone(row);
    if (copy?.sky?.dome.kind !== 'photo') return copy;
    copy.sky.dome.photos.sort((a, b) => a.id.localeCompare(b.id));
    for (const photo of copy.sky.dome.photos) { delete photo.image; delete photo.gain; }
    return copy;
  };
  expect(byId(repaired)).toEqual(byId(shipped));
  const files = photoKeyFiles(shipped!);
  for (const [id, file] of Object.entries(files)) expect(file.color, id).toMatch(/^\/assets\/pine-hollow\/hdri\/.+\.key\.jpg$/);
  expect(Object.keys(files).sort()).toEqual(Object.keys(photoKeyFiles(repaired!)).sort());
});
