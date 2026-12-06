// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER2c: the prefill cooked 27 zones one after another on 4 of the MacBook's 18 cores. A worker with
// a slot pool runs jobs side by side, biggest (by last cook seconds) first, each on up to 7 slots or 1 when its last cook
// was warm, never past the pool, and a failed job gives its slots back. Made-up jobs, traced from outside the sandbox.
// oxlint-disable-next-line import/no-nodejs-modules -- Shardfiles are addressed by their real hash.
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns its folders and the trace.
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join, resolve} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {createCookWorker, jobSlots, MAX_JOB_SLOTS, WARM_SECONDS} from '../src/cook/game/cookWorker';
import {DEFAULT_LIMITS} from '../src/cook/game/cookRunJob';
import {folderStore} from '../src/cook/game/packStore';

const root = resolve('.'), scratch = mkdtempSync(join(tmpdir(), 'cook-slot-pool-'));
afterAll(() => { rmSync(scratch, {recursive: true, force: true}); });

test('a job asks for up to 7 slots, or 1 when its last cook was warm', () => {
  expect(jobSlots(9, undefined)).toBe(MAX_JOB_SLOTS);
  expect(jobSlots(9, 900)).toBe(7);
  expect(jobSlots(4, 900)).toBe(4);
  expect(jobSlots(9, WARM_SECONDS - 1)).toBe(1);
  expect(jobSlots(9, WARM_SECONDS)).toBe(7);
});

test('the pool is never exceeded, the biggest starts first, and a failed job frees its slots', {timeout: 60_000}, async () => {
  // huge (7 slots) and large (7) cannot share 9 slots; the warm zones (1 each) fill beside huge; broken fails at once.
  const zones = [
    {slug: 'warm-a', seconds: 5, sleep: 300}, {slug: 'large', seconds: 200, sleep: 300}, {slug: 'warm-b', seconds: 6, sleep: 300},
    {slug: 'huge', seconds: 900, sleep: 2500}, {slug: 'broken', seconds: 4, sleep: 0, fail: true}, {slug: 'warm-c', seconds: 7, sleep: 300},
  ].map(zone => {
    const bytes = new TextEncoder().encode(JSON.stringify({slug: zone.slug, sleep: zone.sleep, fail: zone.fail === true}));
    return {...zone, bytes, hash: createHash('sha256').update(bytes).digest('hex')};
  });
  const trace = join(scratch, 'trace.jsonl');
  const worker = createCookWorker({build: 'pool', store: folderStore(join(scratch, 'store')), serverPacks: join(scratch, 'server'), scratch: join(scratch, 'work'),
    launcher: {root, execPath: process.execPath, loader: join(root, 'src/scripts/bake-loader.mjs'), script: join(root, 'test/fixtures/cook-job-sleep.mjs'),
      wrap: [process.execPath, join(root, 'test/fixtures/cook-job-trace.mjs'), trace], limits: {...DEFAULT_LIMITS, seconds: 30}},
    source: {heads: () => Promise.resolve(zones.map(({slug, hash}, row) => ({slug, hash, revision: row + 1}))),
      download: hash => Promise.resolve(zones.find(zone => zone.hash === hash)?.bytes ?? new Uint8Array())},
    pool: {slots: 9, estimate: head => zones.find(zone => zone.slug === head.slug)?.seconds}});
  const rows = await worker.recook(['live']);
  expect(rows).toHaveLength(zones.length);
  expect(rows.find(row => row.slug === 'broken')?.state).toBe('failed');
  const events = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line) as {at: number; slug: string; event: string; slots?: number});
  const starts = events.filter(event => event.event === 'start');
  // The trace is written by each job's own wrapper process, so jobs launched together log in whatever order their processes
  // boot (main CI saw warm-c first, run 47628512121): the biggest-first order is the first 7-slot start, which large can only
  // take after huge ends.
  expect(starts.find(event => event.slots === MAX_JOB_SLOTS)).toMatchObject({slug: 'huge', slots: 7});
  let used = 0, peak = 0;
  const granted = new Map<string, number>();
  for (const event of events) {
    if (event.event === 'start') { granted.set(event.slug, event.slots ?? 0); used += event.slots ?? 0; }
    else used -= granted.get(event.slug) ?? 0;
    peak = Math.max(peak, used);
    expect(used).toBeLessThanOrEqual(9);
  }
  expect(peak).toBe(9);
  expect(Object.fromEntries(starts.map(event => [event.slug, event.slots]))).toMatchObject({huge: 7, large: 7, 'warm-a': 1, 'warm-b': 1, 'warm-c': 1, broken: 1});
  // large waits for huge's slots; the warm zones and the broken one run beside huge, and broken's slot goes to the next.
  const at = (slug: string, event: string) => events.find(row => row.slug === slug && row.event === event)?.at ?? Number.NaN;
  expect(at('large', 'start')).toBeGreaterThanOrEqual(at('huge', 'end'));
  expect(at('warm-c', 'start')).toBeLessThan(at('huge', 'end'));
});
