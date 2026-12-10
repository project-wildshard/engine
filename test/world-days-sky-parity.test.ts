// HOST-AUDIT HA6 (G2): the page draws the sky a `world/days` row carries. The format's `ha6-day-sky` repair fills the
// row from a look's own sky (a photo-keyed sky's, a toon sky's), so on every pinned product with such a look, the input
// each sky renderer reads from the repaired row (over the look's leftovers) must be the look it read before: every
// clock field, key, packed key, frame and preset value. Frames name their presets afresh (`key.<i>`), so frames are
// compared by the preset each one shows. Then an edit to the row reaches the drawn input.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseKeyedSky, type KeyedSkyStyle } from '@wildshard/format/keyedSky';
import { parseToonLook } from '@wildshard/format/toonLook';
import { daySkyRow, photoSkyInput, toonSkyOf } from '../src/shared/game/looks/daySkyInput';
import { builtFolder } from '../src/test/game/builtFolder';

interface PinRow { readonly slug: string }
interface Framed { readonly frames: readonly (readonly [number, string])[]; readonly presets: Readonly<Record<string, unknown>> }
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const repair = FORMAT_MIGRATIONS.find(step => step.id === 'ha6-day-sky');
/** The repaired row's dome, so each look asks only for its own. */
const domeOf = (section: unknown): string | undefined => (section as { rows?: { days?: { sky?: { dome: { kind: string } } }[] } } | undefined)?.rows?.days?.[0]?.sky?.dome.kind;
/** The row with that dome, when the product's row has one. */
const rowWith = (section: unknown, dome: 'photo' | 'toon'): ReturnType<typeof daySkyRow> => domeOf(section) === dome ? daySkyRow(section, dome) : undefined;
const READS = ['look/toon', 'look/keyed-sky', 'look/painted', 'world/days'] as const;

/** A clock with its frames as (point, preset) pairs, so preset names drop out. */
function framed<T extends Framed>(clock: T): Omit<T, 'frames' | 'presets'> & { shown: unknown[] } {
  const { frames, presets, ...rest } = clock;
  return { ...rest, shown: frames.map(([at, name]) => [at, presets[name]]) };
}

/** Each pinned product's repaired sections, when it has a look sky the repair reads. */
function repairedPins(): { slug: string; all: Map<string, unknown> }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  return pins.flatMap(pin => {
    const folder = builtFolder(pin.slug), all = new Map<string, unknown>();
    if (!existsSync(join(folder, 'sections'))) return [];
    for (const name of READS) { const path = join(folder, 'sections', `${name}.json`); if (existsSync(path)) all.set(name, read(path)); }
    if (!all.has('look/keyed-sky') && !all.has('look/toon')) return [];
    const shard = { index: read(join(folder, 'shard.json')) as Record<string, unknown>, sections: all, mounts: new Map<string, unknown>() };
    if (repair?.repairs?.(shard) === true) repair.apply(shard);
    return [{ slug: pin.slug, all }];
  });
}

test('a repaired world/days sky draws the look it came from (HA6)', () => {
  expect(repair).toBeDefined();
  const checked: string[] = [];
  for (const { slug, all } of repairedPins()) {
    const days = all.get('world/days');
    const photo = rowWith(days, 'photo'), toon = rowWith(days, 'toon');
    if (photo !== undefined) {
      const look = all.get('look/keyed-sky'), drawn = parseKeyedSky(photoSkyInput(photo, look));
      expect(framed(drawn), slug).toEqual(framed(parseKeyedSky(look)));
      checked.push(slug);
    }
    if (toon !== undefined) {
      const row = parseToonLook(all.get('look/toon')), drawn = parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) });
      expect({ ...drawn.sky, day: framed(drawn.sky.day) }, slug).toEqual({ ...row.sky, day: framed(row.sky.day) });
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
  const style: KeyedSkyStyle = parseKeyedSky(photoSkyInput(photo, keyed.all.get('look/keyed-sky')));
  const shown = style.presets[style.frames[0]![1]]!;
  expect([shown.light, shown.lightI, style.start]).toEqual([0x123456, 7, 0.3]);
  expect(style.keys[photo.sky.dome.photos[0]!.id]?.sunU).toBe(0.25);

  const toon = structuredClone(rowWith(toonPin.all.get('world/days'), 'toon'));
  if (toon?.sky?.dome.kind !== 'toon') throw new Error('no toon dome');
  toon.sky.keys[0]!.look = { ...toon.sky.keys[0]!.look, dome: { zenith: [0.1, 0.2, 0.3] } };
  toon.sky.dome = { ...toon.sky.dome, radius: 1234 };
  const row = parseToonLook(toonPin.all.get('look/toon')), sky = parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) }).sky;
  expect(sky.day.presets[sky.day.frames[0]![1]]!.sky.zenith).toEqual([0.1, 0.2, 0.3]);
  expect(sky.dome.radius).toBe(1234);
});

test('a sky part no renderer draws is refused by name (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'photo') !== undefined);
  const photo = structuredClone(pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'photo'));
  if (pin === undefined || photo?.sky === undefined) throw new Error('no photo pin');
  photo.sky.cloudShadow = { strength: 0.5, scale: 100, speed: 1 };
  expect(() => photoSkyInput(photo, pin.all.get('look/keyed-sky'))).toThrow(/cloudShadow/);
  delete photo.sky.cloudShadow;
  const look = pin.all.get('look/keyed-sky');
  expect(() => photoSkyInput(photo, undefined)).toThrow(/look\/keyed-sky/);
  const refused = (edit: (row: NonNullable<typeof photo>) => void, why: RegExp): void => {
    const row = structuredClone(photo);
    edit(row);
    expect(() => photoSkyInput(row, look)).toThrow(why);
  };
  refused(row => { row.sky!.keys[0]!.look = { ...row.sky!.keys[0]!.look, exposure: 1 }; }, /key 0 sets exposure/);
  refused(row => { row.rate = 0; }, /frozen rate/);
  refused(row => { row.units = 'hour'; }, /phase clock/);
  refused(row => { delete row.path; }, /path/);
  refused(row => { if (row.sky?.dome.kind === 'photo') row.sky.dome.moon = 'nowhere'; }, /moon/);
  refused(row => { if (row.sky?.dome.kind === 'photo') delete row.sky.dome.photos[0]!.width; }, /not packed/);
  refused(row => { if (row.sky?.dome.kind === 'photo') row.sky.dome.photos[0]!.id = 'elsewhere'; }, /elsewhere/);
  refused(row => { delete row.path!.moon; }, /path/);
});

test('keys that make one preset share it, and a dome the look cannot draw is refused (HA6)', () => {
  const pin = repairedPins().find(p => rowWith(p.all.get('world/days'), 'toon') !== undefined);
  const toon = structuredClone(pin === undefined ? undefined : rowWith(pin.all.get('world/days'), 'toon'));
  if (pin === undefined || toon?.sky === undefined) throw new Error('no toon pin');
  const row = parseToonLook(pin.all.get('look/toon')), one = toon.sky.keys[0]!;
  // 65 keys at one look: no more presets than the look's own leftovers make (the renderer caps them at 64)
  toon.sky.keys = Array.from({ length: 65 }, (_, i) => ({ ...one, at: i / 64 }));
  const sky = parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) }).sky;
  expect(Object.keys(sky.day.presets).length).toBeLessThanOrEqual(Object.keys(row.sky.day.presets).length);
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
