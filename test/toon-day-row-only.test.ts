// HOST-AUDIT HA7 (`look.toon-day`, G2): a toon look may name no `sky.day` or `sky.cycleSeconds`; its day is then the
// shard's one `world/days` row (format 0.110). On every pinned product with a toon look, the look with its day taken
// out and the row the format's repairs write must draw the sky the look drew (the page's `toonSkyDay`, the `day.toon`
// host's day) and run the server's clock (`sectionWorld`: the row, with the curves `toonSkyDay` gives) step for step.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseToonLook, TOON_DAY_PRESET } from '@wildshard/format/toonLook';
import { DayCycle } from '@wildshard/engine/world/dayCycle';
import { dayClock } from '../src/shared/game/looks/dayClock';
import { daySkyRow, toonSkyDay, type ToonSkyDay } from '../src/shared/game/looks/daySkyInput';
import { declaredDay } from '../src/shared/game/shard/declaredRows';
import { builtFolder } from '../src/test/game/builtFolder';
import { FROZEN_TOON, frozenToon } from './fixtures/frozenToon';

interface PinRow { readonly slug: string }
type ToonSky = ReturnType<typeof parseToonLook>['sky'];
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const REPAIRS = new Set(['ha6-day-sky', 'ha6-held-day', 'ha6-sky-leftovers']);

/** A day with its frames as (point, preset) pairs, so preset names drop out (the row's keys are named by place). */
function framed(day: ToonSkyDay['day']): unknown {
  const { frames, presets, ...rest } = day;
  return { ...rest, shown: frames.map(([at, name]) => [at, presets[name]]) };
}
/** A number the row holds in other units, to 1e-9. */
const near = (value: number): number => Math.round(value * 1e9) / 1e9;

/** The pinned toon looks, each with the row the format's repairs write and its sky with the day taken out. */
function switched(): readonly { readonly slug: string; readonly own: ToonSky; readonly bare: ToonSky; readonly row: NonNullable<ReturnType<typeof daySkyRow>> }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  // Driftwood r28 ships its toon look as rows: the look they draw, with its own day, is the toon subject (frozenToon.ts)
  const subjects = [...pins.flatMap(pin => {
    const folder = builtFolder(pin.slug), file = join(folder, 'sections/look/toon.json');
    return existsSync(file) ? [{ slug: pin.slug, look: read(file), days: read(join(folder, 'sections/world/days.json')), index: read(join(folder, 'shard.json')) }] : [];
  }), { slug: FROZEN_TOON, look: frozenToon().own, days: { rows: { days: [] } }, index: {} }];
  return subjects.flatMap(pin => {
    const look = pin.look as { sky: Record<string, unknown> };
    if (look.sky['day'] === undefined) return [];
    const sections = new Map<string, unknown>([['look/toon', structuredClone(look)], ['world/days', pin.days]]);
    const shard = { index: pin.index as Record<string, unknown>, sections, mounts: new Map<string, unknown>() };
    for (const step of FORMAT_MIGRATIONS) if (REPAIRS.has(step.id) && step.repairs?.(shard) === true) step.apply(shard);
    const row = daySkyRow(sections.get('world/days'), 'toon');
    if (row === undefined) throw new Error(`${pin.slug}: the repairs wrote no toon world/days row`);
    const { day: _day, cycleSeconds: _cycle, ...rest } = look.sky;
    return [{ slug: pin.slug, own: parseToonLook(look).sky, bare: parseToonLook({ ...look, sky: rest }).sky, row }];
  });
}

test('a toon look with no day draws the sky it drew from the world/days row (HA7)', () => {
  const looks = switched();
  expect(looks.length, 'pins with a toon look that names its day').toBeGreaterThan(0);
  for (const { slug, own, bare, row } of looks) {
    expect(() => toonSkyDay(bare, undefined), slug).toThrow(/names no sky.day/u);
    const drawn = toonSkyDay(bare, row), was = toonSkyDay(own, undefined);
    expect({ ...drawn, day: framed(drawn.day), cycleSeconds: near(drawn.cycleSeconds) }, slug)
      .toEqual({ ...was, day: framed(was.day), cycleSeconds: near(was.cycleSeconds) });
  }
});

test('the server runs the clock it ran from the row and the curves the bare look lends (HA7)', () => {
  for (const { slug, own, bare, row } of switched()) {
    const was = toonSkyDay(own, undefined), before = new DayCycle(dayClock(TOON_DAY_PRESET, was.day, { dusk: 'dusk' }).spec);
    before.cycle = was.cycleSeconds;
    const after = declaredDay(row, dayClock(TOON_DAY_PRESET, toonSkyDay(bare, row).day, { dusk: 'dusk' }).spec.curves);
    const a = new Vector3(), b = new Vector3(), dt = Math.min(before.cycle, 2880) / 600;
    for (let step = 0; step <= 1200; step += 1) {
      const at = `${slug} step ${step}`;
      expect(after.dayPhase, at).toBe(before.dayPhase);
      expect(after.hour, at).toBeCloseTo(before.hour, 4);
      expect(after.sunDir.distanceTo(before.sunDir), at).toBeLessThan(1e-6);
      expect(after.moonAt(a).distanceTo(before.moonAt(b)), at).toBeLessThan(1e-6);
      for (const curve of ['night', 'dusk', 'dawn', 'lamps'] as const) expect(after[curve], `${at} ${curve}`).toBeCloseTo(before[curve], 6);
      before.update(dt); after.update(dt);
    }
  }
});
