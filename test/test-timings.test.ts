// LAND-SIMPLIFY LS2 (J250, J258): measured test seconds are build output. Main's ci merges its shard reports into
// a table kept in the Actions cache; the planner and the local readers read that table, or fall back to defaults.
// oxlint-disable-next-line import/no-nodejs-modules -- Real report and table files in an owned scratch directory.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Scratch paths.
import { join, resolve } from 'node:path';
import { afterAll, afterEach, expect, test } from 'vitest';
import { collectTimings, readTimings, readWeights, timingsDir, writeTimings } from '../src/scripts/test-timings.mjs';
import { createEnginePlan, readEnginePlan } from '../src/scripts/engine-ci-plan.ts';
import { readDurations } from '../src/scripts/test-shard-plan.ts';
import amberRun from './fixtures/ci/amber-43792777770.json' with { type: 'json' };
import shardSeven from './fixtures/ci/amber-44148096662.json' with { type: 'json' };

mkdirSync(resolve('tmp'), { recursive: true });
const scratch = mkdtempSync(resolve('tmp/test-timings-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => { Reflect.deleteProperty(process.env, 'WS_TIMINGS_DIR'); });

const write = (path: string, value: unknown): void => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, JSON.stringify(value)); };
const report = (run: string, files: { file: string; state: string; durationMs: number }[]) =>
  ({ schema: 'engine-ci-budget/2', sha: 'b'.repeat(40), run, endedAt: 1_000, files });

test('a run\'s reports replace measured files, keep unmeasured ones and drop files outside its inventory', () => {
  const run = join(scratch, 'run-a');
  write(join(run, 'engine-ci-1/engine-ci/plan.json'), { ring: 'full', sha: 'b'.repeat(40), files: ['test/a.test.ts', 'test/b.test.ts', 'test/c.test.ts'] });
  write(join(run, 'engine-ci-1/engine-ci/shard-1-ordinary.json'), report('42', [{ file: 'test/a.test.ts', state: 'passed', durationMs: 2500 }]));
  write(join(run, 'engine-ci-2/engine-ci/shard-2-native.json'), report('42', [
    { file: 'test/b.test.ts', state: 'failed', durationMs: 9000 }, { file: 'test/gone.test.ts', state: 'passed', durationMs: 1 }]));
  write(join(run, 'engine-ci-2/engine-ci/shard-2-wall.json'), { shard: '2', elapsedMs: 5 });
  const previous = { version: 1 as const, run: '41', sha: 'a'.repeat(40), measuredAt: 0,
    full: { 'test/a.test.ts': 1, 'test/b.test.ts': 4, 'test/deleted.test.ts': 3 }, ring1: { 'test/r.test.ts': 2 } };
  const result = collectTimings(previous, run);
  expect(result?.measured).toBe(1);
  expect(result?.timings).toMatchObject({ run: '42', sha: 'b'.repeat(40), measuredAt: 1_000,
    full: { 'test/a.test.ts': 2.5, 'test/b.test.ts': 4 }, ring1: { 'test/r.test.ts': 2 } });
  expect(Object.keys(result?.timings.full ?? {})).toEqual(['test/a.test.ts', 'test/b.test.ts']);
  expect(collectTimings(previous, join(scratch, 'no-such-run'))).toBeNull();
});

test('readers share one table, and with none they get defaults instead of a committed file', () => {
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'empty');
  expect(timingsDir()).toBe(join(scratch, 'empty'));
  expect(readTimings()).toBeNull();
  expect(readWeights('full')).toEqual({});
  expect(readDurations()).toBeNull();
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'table');
  writeTimings({ version: 1, run: '7', sha: 'c'.repeat(40), measuredAt: 1, full: { 'test/a.test.ts': 3 }, ring1: { 'test/a.test.ts': 1 } });
  expect(readWeights('full')).toEqual({ 'test/a.test.ts': 3 });
  expect(readWeights('1')).toEqual({ 'test/a.test.ts': 1 });
  expect(readDurations()).toEqual(new Map([['test/a.test.ts', 3]]));
  write(join(scratch, 'bad/timings.json'), { version: 1, run: '7', sha: 'c', full: { 'test/a.test.ts': -1 }, ring1: {} });
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'bad');
  expect(readTimings()).toBeNull();
});

test('the exact plan uses its ordinary width for both cost and dispatch', () => {
  const files = Array.from({ length: 6 }, (_, index) => `test/ordinary-${String(index)}.test.ts`);
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'width');
  writeTimings({ version: 1, run: '11', sha: 'd'.repeat(40), measuredAt: 2, full: Object.fromEntries(files.map(file => [file, 10])), ring1: {} });
  const legacy = createEnginePlan('full', files), widened = createEnginePlan('full', files, 3);
  expect(legacy.curve[0]?.seconds).toBe(legacy.setupSeconds + 30 * legacy.factor);
  expect(widened.curve[0]?.seconds).toBe(widened.setupSeconds + 20 * widened.factor);
  const path = join(scratch, 'width/plan.json');
  write(path, widened);
  expect(readEnginePlan(path, files).ordinaryWorkers).toBe(3);
  const { ordinaryWorkers: _ordinary, ...historic } = legacy;
  write(path, historic);
  expect(readEnginePlan(path, files).ordinaryWorkers).toBe(2);
  write(path, { ...widened, ordinaryWorkers: 4 });
  expect(() => readEnginePlan(path, files)).toThrow();
});

test('the planner uses the table when it has one, and on a miss plans every shard it may and says so', () => {
  const files = Array.from({ length: 40 }, (_, index) => `test/f${String(index).padStart(2, '0')}.test.ts`);
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'miss');
  const missed = createEnginePlan('full', files);
  expect(missed.timings).toBe('default');
  expect(missed.count).toBe(missed.curve.length);
  expect(missed.unknown).toEqual(files);
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'hit');
  writeTimings({ version: 1, run: '8', sha: 'd'.repeat(40), measuredAt: 1, full: Object.fromEntries(files.map(file => [file, 1])), ring1: {} });
  const planned = createEnginePlan('full', files);
  expect(planned.timings).toBe('measured');
  expect(planned.unknown).toEqual([]);
  expect(planned.count).toBeLessThan(missed.count);
});

test('new files over budget only on their 60 s guesses plan on the median with a warning; a measured overrun is AMBER', () => {
  const measuredFiles = Array.from({ length: 40 }, (_, index) => `test/m${String(index).padStart(2, '0')}.test.ts`);
  const fresh = Array.from({ length: 200 }, (_, index) => `test/new${String(index).padStart(3, '0')}.test.ts`);
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'fresh');
  writeTimings({ version: 1, run: '9', sha: 'e'.repeat(40), measuredAt: 1, full: Object.fromEntries(measuredFiles.map(file => [file, 1])), ring1: {} });
  const plan = createEnginePlan('full', [...measuredFiles, ...fresh]);
  expect(plan.unknown).toEqual(fresh);
  expect(plan.count).toBe(plan.curve.length);
  expect(Math.max(...plan.shards.map(shard => shard.expectedSeconds))).toBeLessThanOrEqual(240);
  // One measured 200 s file can't fit any shard: a real floor, AMBER (J295). The run plans its fastest count and says so.
  writeTimings({ version: 1, run: '9', sha: 'e'.repeat(40), measuredAt: 1, full: { ...Object.fromEntries(measuredFiles.map(file => [file, 1])), 'test/m00.test.ts': 200 }, ring1: {} });
  const lines: string[] = [], log = console.log;
  console.log = (line: string) => { lines.push(line); };
  try {
    const over = createEnginePlan('full', [...measuredFiles, ...fresh]);
    expect(Math.max(...over.shards.map(shard => shard.expectedSeconds))).toBe(Math.min(...over.curve.map(row => row.seconds)));
    expect(over.files).toContain('test/m00.test.ts');
  } finally { console.log = log; }
  expect(lines.some(line => line.includes('AMBER shard floor') && line.includes('test/m00.test.ts 200 s'))).toBe(true);
});

test('the real shard-3 AMBER inventory fits the existing headroom without losing files', () => {
  // All 1,555 reported file clocks from main run 43792777770, not synthetic
  // weights: its final charged shard-3 wall was 314,066 ms.
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'amber-replay');
  writeTimings({ version: 1, run: amberRun.run, sha: amberRun.sha, measuredAt: 0, full: amberRun.full, ring1: {} });
  const files = Object.keys(amberRun.full), plan = createEnginePlan('full', files);
  expect(files).toHaveLength(1555);
  expect(plan.unknown).toEqual([]);
  // Every old choice exhausted the 240 s reserve. The selected plan must
  // now meet the preferred 230 s bar with the same factor/setup charge.
  expect(plan.curve.filter(row => row.count <= 15).every(row => row.seconds > 240)).toBe(true);
  expect(Math.max(...plan.shards.map(shard => shard.expectedSeconds))).toBeLessThanOrEqual(230);
  expect(plan).toMatchObject({ factor: 1.35, setupSeconds: 70 });
  const actual = plan.shards.flatMap(shard => [...shard.native, ...shard.ordinary]);
  expect([...actual].sort()).toEqual([...files].sort());
  expect(new Set(actual).size).toBe(files.length);
});

test('46360316492: one file past the bar stays AMBER in its own shard; the others keep their headroom', () => {
  // Main run 46356878111 measured test/desktop-etc1s.test.ts at 262 s. The next run planned its fastest count, 13 shards
  // all pinned near that floor (~364 s each, every one past the 240 s stuck limit), and shard 6 was stopped as STUCK.
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'floor-replay');
  const floor = 'test/floor.test.ts', full = { ...amberRun.full, [floor]: 262 };
  writeTimings({ version: 1, run: amberRun.run, sha: amberRun.sha, measuredAt: 0, full, ring1: {} });
  const lines: string[] = [], log = console.log;
  console.log = (line: string) => { lines.push(line); };
  let plan: ReturnType<typeof createEnginePlan>;
  try { plan = createEnginePlan('full', Object.keys(full), 3); } finally { console.log = log; }
  expect(lines.some(line => line.includes('AMBER shard floor') && line.includes(`${floor} 262 s`))).toBe(true);
  const [held, ...rest] = [...plan.shards].sort((a, b) => Number(b.ordinary.includes(floor)) - Number(a.ordinary.includes(floor)));
  expect(held?.ordinary).toContain(floor);
  expect(held?.expectedSeconds).toBeGreaterThan(240);
  expect(Math.max(...rest.map(shard => shard.expectedSeconds))).toBeLessThanOrEqual(230);
  const fastest = Math.min(...plan.curve.map(row => row.seconds));
  expect(plan.count).toBeGreaterThan(plan.curve.find(row => row.seconds === fastest)?.count ?? Infinity);
  const actual = plan.shards.flatMap(shard => [...shard.native, ...shard.ordinary]);
  expect([...actual].sort()).toEqual(Object.keys(full).sort());
});

test('44148096662: the shard-7 AMBER clocks retain preferred headroom and every discovered file', () => {
  process.env['WS_TIMINGS_DIR'] = join(scratch, 'shard-seven-replay');
  writeTimings({ version: 1, run: shardSeven.run, sha: shardSeven.sha, measuredAt: 0, full: shardSeven.full, ring1: {} });
  const files = [...Object.keys(shardSeven.full), ...shardSeven.unmeasured], plan = createEnginePlan('full', files);
  // The original native and ordinary suites all passed; their charged wall
  // crossed 300 s. Redistribute the real inventory instead of raising its cap.
  expect(files).toHaveLength(1880);
  expect(plan.unknown).toEqual(shardSeven.unmeasured);
  // HA20 deleted awareness-verbs, so its native group no longer charges every worker: 24 shards now just reach 230 s
  expect(plan.curve.filter(row => row.count <= 23).every(row => row.seconds > 230)).toBe(true);
  expect(Math.max(...plan.shards.map(shard => shard.expectedSeconds))).toBeLessThanOrEqual(230);
  expect(plan).toMatchObject({ factor: 1.35, setupSeconds: 70 });
  const actual = plan.shards.flatMap(shard => [...shard.native, ...shard.ordinary]);
  expect([...actual].sort()).toEqual([...files].sort());
  expect(new Set(actual).size).toBe(files.length);
});
