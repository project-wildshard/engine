// HOST-AUDIT HA6 (G2): the page draws the sky a `world/days` row carries. On the pinned products that ship a sky row
// (a photo dome, a toon dome), an edit to the row reaches the drawn input, a part no renderer draws is refused by name,
// and a packed photo draws as its unpacked pair does. (The parity of each row with the look it was repaired from went
// with the format's migration chain in 0.122.0: no pin carries a look sky any more.)
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseKeyedSky, type KeyedSkyStyle } from '@wildshard/format/keyedSky';
import { parseToonLook } from '@wildshard/format/toonLook';
import { daySkyRow, photoKeyFiles, photoSkyInput, photosUnpacked, toonSkyDay, toonSkyOf } from '../src/shared/game/looks/daySkyInput';
import { builtFolder } from '../src/test/game/builtFolder';
import { frozenToon } from './fixtures/frozenToon';

interface PinRow { readonly slug: string }
interface Framed { readonly frames: readonly (readonly [number, string])[]; readonly presets: Readonly<Record<string, unknown>> }
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
/** The row's dome, so each look asks only for its own. */
const domeOf = (section: unknown): string | undefined => (section as { rows?: { days?: { sky?: { dome: { kind: string } } }[] } } | undefined)?.rows?.days?.[0]?.sky?.dome.kind;
/** The row with that dome, when the product's row has one. */
const rowWith = (section: unknown, dome: 'photo' | 'toon'): ReturnType<typeof daySkyRow> => domeOf(section) === dome ? daySkyRow(section, dome) : undefined;

/** Each pinned product's shipped `world/days` section, when it ships one. */
function shippedPins(): { slug: string; days: unknown }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  return pins.flatMap(pin => {
    const path = join(builtFolder(pin.slug), 'sections/world/days.json');
    return existsSync(path) ? [{ slug: pin.slug, days: read(path) }] : [];
  });
}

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

test('an edit to the row reaches the drawn sky (HA6)', () => {
  const pins = shippedPins();
  const keyed = pins.find(pin => rowWith(pin.days, 'photo') !== undefined);
  const toonPin = pins.find(pin => rowWith(pin.days, 'toon') !== undefined);
  expect(keyed).toBeDefined(); expect(toonPin).toBeDefined();
  if (keyed === undefined || toonPin === undefined) return;

  const photo = structuredClone(rowWith(keyed.days, 'photo'));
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

  const toon = structuredClone(rowWith(toonPin.days, 'toon'));
  if (toon?.sky?.dome.kind !== 'toon') throw new Error('no toon dome');
  toon.sky.keys[0]!.look = { ...toon.sky.keys[0]!.look, dome: { ...toon.sky.keys[0]!.look.dome, zenith: [0.1, 0.2, 0.3] } };
  toon.sky.dome = { ...toon.sky.dome, radius: 1234 };
  const row = parseToonLook(frozenToon().own), sky = toonSkyDay(parseToonLook({ ...row, sky: toonSkyOf(toon, row.sky) }).sky, undefined);
  expect(sky.day.presets[sky.day.frames[0]![1]]!.sky.zenith).toEqual([0.1, 0.2, 0.3]);
  expect(sky.dome.radius).toBe(1234);
});

test('a sky part no renderer draws is refused by name (HA6)', () => {
  const pin = shippedPins().find(p => rowWith(p.days, 'photo') !== undefined);
  const photo = structuredClone(pin === undefined ? undefined : rowWith(pin.days, 'photo'));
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
  const pin = shippedPins().find(p => rowWith(p.days, 'photo') !== undefined);
  const photo = structuredClone(pin === undefined ? undefined : rowWith(pin.days, 'photo'));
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
