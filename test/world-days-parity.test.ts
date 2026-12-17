// HOST-AUDIT HA6 (G2): the server reads `world/days` before the look sections. The format's `ha6-day-sky` repair fills
// that row from a look's own clock (a keyed sky's, a toon sky's), so on every pinned product with such a look, the clock
// the row runs (with the look's light curves, which the row has no field for) must be the clock the look ran: the same
// hour, phase, world phase, sun and moon, night, dusk, dawn and lamps, step after step. This runs the repair on each
// pinned product's sections and holds the two clocks together over two whole days, 600 steps a day.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseToonLook, TOON_DAY_PRESET } from '@wildshard/format/toonLook';
import { DayCycle } from '@wildshard/engine/world/dayCycle';
import { dayClock } from '../src/shared/game/looks/dayClock';
import { keyedSkyDaySpec } from '../src/shared/game/looks/keyedSkyClock';
import { toonSkyDay } from '../src/shared/game/looks/daySkyInput';
import { declaredDay } from '../src/shared/game/shard/declaredRows';
import { builtFolder } from '../src/test/game/builtFolder';
import { FROZEN_TOON, frozenToon } from './fixtures/frozenToon';
import type { ShardRows } from '@wildshard/format/rows';

interface PinRow { readonly slug: string }
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const repair = FORMAT_MIGRATIONS.find(step => step.id === 'ha6-day-sky');

/** The sections the repair reads and writes, read from a product's built folder. */
const READS = ['look/toon', 'look/keyed-sky', 'look/painted', 'world/days'] as const;
function sections(folder: string): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const name of READS) { const path = join(folder, 'sections', `${name}.json`); if (existsSync(path)) out.set(name, read(path)); }
  return out;
}

/** The clock reads the proof compares. */
type Clock = Pick<DayCycle<unknown>, 'dayPhase' | 'phase' | 'hour' | 'body' | 'sunDir' | 'moonAt' | 'night' | 'dusk' | 'dawn' | 'lamps' | 'update' | 'pickTime' | 'cycle'>;
/** The toon look's sky, when the product has one. */
const toonSky = (all: ReadonlyMap<string, unknown>): ReturnType<typeof parseToonLook>['sky'] | undefined =>
  all.has('look/toon') ? parseToonLook(all.get('look/toon')).sky : undefined;

/** The look's own clock, as the server built it before HA6. */
function lookClock(all: ReadonlyMap<string, unknown>): Clock | undefined {
  const toon = toonSky(all);
  if (toon !== undefined) { const own = toonSkyDay(toon, undefined), clock = new DayCycle(dayClock(TOON_DAY_PRESET, own.day, { dusk: 'dusk' }).spec); clock.cycle = own.cycleSeconds; return clock; }
  return all.has('look/keyed-sky') ? new DayCycle(keyedSkyDaySpec(all.get('look/keyed-sky'))) : undefined;
}

/** What the server reads now: the repaired row, with the look's curves. */
function rowClock(all: ReadonlyMap<string, unknown>): Clock | undefined {
  const toon = toonSky(all);
  const curves = toon !== undefined ? dayClock(TOON_DAY_PRESET, toonSkyDay(toon, undefined).day, { dusk: 'dusk' }).spec.curves
    : all.has('look/keyed-sky') ? keyedSkyDaySpec(all.get('look/keyed-sky')).curves : undefined;
  const row = (all.get('world/days') as { rows?: { days?: ShardRows['days'] } } | undefined)?.rows?.days?.[0];
  return row === undefined ? undefined : declaredDay(row, curves);
}

test('a repaired world/days row runs the clock its look ran (HA6)', () => {
  expect(repair).toBeDefined();
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  const checked: string[] = [];
  // Driftwood r28 ships its toon look as rows: the look they draw, with its own day, is the toon subject (frozenToon.ts)
  const subjects = [...pins.flatMap(pin => {
    const folder = builtFolder(pin.slug);
    return existsSync(join(folder, 'sections')) ? [{ slug: pin.slug, all: sections(folder), index: read(join(folder, 'shard.json')) as Record<string, unknown> }] : [];
  }), { slug: FROZEN_TOON, all: new Map<string, unknown>([['look/toon', frozenToon().own], ['world/days', { rows: { days: [] } }]]), index: {} }];
  for (const pin of subjects) {
    const { all } = pin, before = lookClock(all);
    if (before === undefined) continue;
    const shard = { index: pin.index, sections: all, mounts: new Map<string, unknown>() };
    if (repair?.repairs?.(shard) === true) repair.apply(shard);
    const after = rowClock(all);
    expect(after, `${pin.slug}: the repair wrote no world/days row`).toBeDefined();
    if (after === undefined) continue;
    const a = new Vector3(), b = new Vector3();
    expect(after.cycle).toBeCloseTo(before.cycle, 6);
    const dt = before.cycle / 600, steps = 1200;
    for (let step = 0; step <= steps; step += 1) {
      const at = `${pin.slug} step ${step}`;
      expect(after.dayPhase, at).toBe(before.dayPhase);
      expect(after.phase, at).toBeCloseTo(before.phase, 6);
      expect(after.hour, at).toBeCloseTo(before.hour, 4);
      expect(after.body, at).toBe(before.body);
      expect(after.sunDir.distanceTo(before.sunDir), at).toBeLessThan(1e-6);
      expect(after.moonAt(a).distanceTo(before.moonAt(b)), at).toBeLessThan(1e-6);
      for (const curve of ['night', 'dusk', 'dawn', 'lamps'] as const) expect(after[curve], `${at} ${curve}`).toBeCloseTo(before[curve], 6);
      before.update(dt); after.update(dt);
    }
    for (const name of ['midday', 'golden', 'sunset', 'night']) {
      before.pickTime(name); after.pickTime(name);
      expect(after.hour, `${pin.slug} ${name}`).toBeCloseTo(before.hour, 6);
    }
    checked.push(pin.slug);
  }
  expect(checked.length, 'pins with a look clock').toBeGreaterThan(0);
});
