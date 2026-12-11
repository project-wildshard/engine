import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { ResidencyAllocator } from '../../../shared/game/grid/allocator';
import type { RoadSign } from '../../../shared/game/grid/roadLayout';
import { ROAD_GRAIN_PLANES, type RoadGrainKind } from './roadGrain';
import { startRoadGrain } from './roadGrainPreparation';
import { roadSignPaintLayout } from './roadSignPaint';
import { startRoadSigns } from './roadSignPreparation';
import { ROAD_WORKER_LOADED } from './roadWorkerHello';
import { ROAD_WORKER_SCRIPT_GRACE_MS, resetRoadWorkers, roadWorkerCounts, waitRoadPainters, warmRoadWorkers } from './roadWorkers';

// The seams step's stall (project/journal 2026-12-11-page-entry): the painters' 30 s deadlines ran from `new Worker`,
// so a script queued behind the page's downloads counted as a worker fault and the card sat on "Terrain seams · 0 batches".
const workers: TestWorker[] = [];
const globals = ['Worker', 'OffscreenCanvas'].map(key => ({ key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) }));
class TestWorker extends EventTarget {
  readonly sent: unknown[] = []; terminated = 0;
  constructor() { super(); workers.push(this); }
  postMessage(message: unknown): void { this.sent.push(message); }
  terminate(): void { this.terminated++; }
  reply(data: unknown): void { this.dispatchEvent(new MessageEvent('message', { data })); }
  /** the script arrived: its module body's hello */
  hello(): void { this.reply({ [ROAD_WORKER_LOADED]: 1 }); }
  plane(kind: RoadGrainKind): void {
    const { width, height } = ROAD_GRAIN_PLANES[kind];
    this.reply({ kind, pixels: new Uint8ClampedArray(width * height * 4), fillStyle: 'rgba(45,47,51,0.55)' });
  }
}
const signs: RoadSign[] = [{ at: { x: 0, z: 0 }, facing: { x: 1, z: 0 }, lines: [{ arrow: 'ahead', names: ['Port'], metres: 120 }] }];
function stub(key: string, value: unknown): void { Object.defineProperty(globalThis, key, { value, configurable: true, writable: true }); }
function nth(index: number): TestWorker { const found = workers[index]; if (found === undefined) throw new Error(`Missing worker ${String(index)}`); return found; }
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] }); stub('Worker', TestWorker); stub('OffscreenCanvas', () => undefined); });
afterEach(() => {
  resetRoadWorkers(); vi.useRealTimers(); vi.restoreAllMocks();
  for (const { key, descriptor } of globals) { if (descriptor === undefined) Reflect.deleteProperty(globalThis, key); else Object.defineProperty(globalThis, key, descriptor); }
  workers.length = 0;
});

test('a script slow over the network is not the painter deadline; the job deadline starts at its answer', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const scope = new Scope('slow road script'), grain = startRoadGrain(scope, new ResidencyAllocator(), 'home');
  if (grain === undefined) throw new Error('Missing preparation');
  try {
    // 45 s for the script to arrive: before, the 30 s deadline from `new Worker` gave up at 30 s
    await vi.advanceTimersByTimeAsync(45_000);
    expect(grain.settled()).toBe(false); expect(grain.loaded()).toBe(false); expect(warn).not.toHaveBeenCalled();
    nth(0).hello(); expect(grain.loaded()).toBe(true);
    nth(0).plane('asphalt'); nth(0).plane('junction'); await grain.ready;
    expect(grain.painted()).toBe(true); expect(grain.get('junction')?.pixels.length).toBe(1024 * 1024 * 4);
    expect(grain.worker?.loadedAt).not.toBeNull();
  } finally { scope.dispose(); }
  const late = new Scope('late road painting'), again = startRoadGrain(late, new ResidencyAllocator(), 'home');
  if (again === undefined) throw new Error('Missing preparation');
  try {
    nth(1).hello(); await vi.advanceTimersByTimeAsync(29_000); expect(again.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1001); expect(again.settled()).toBe(true); expect(again.painted()).toBe(false);
    expect(warn).toHaveBeenCalledWith('[grid] worker grain uses original painting: worker deadline');
  } finally { late.dispose(); }
});

test('a script that never answers gives way after the backstop, signs too', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const scope = new Scope('silent road script'), job = startRoadSigns(scope, new ResidencyAllocator(), 'home', signs, 'outer');
  if (job === undefined) throw new Error('Missing preparation');
  try {
    await vi.advanceTimersByTimeAsync(119_000); expect(job.settled()).toBe(false);
    await vi.advanceTimersByTimeAsync(1001); expect(job.settled()).toBe(true); expect(nth(0).terminated).toBe(1);
    expect(warn).toHaveBeenCalledWith('[grid] worker signs use original painting: worker script never answered');
  } finally { scope.dispose(); }
});

test('a grid entry starts both scripts once; the preparations take them and the hello never reaches a reply check', async () => {
  warmRoadWorkers(); warmRoadWorkers();
  expect(roadWorkerCounts()).toEqual({ made: 2, warm: 2 }); expect(workers).toHaveLength(2);
  nth(0).hello(); nth(1).hello(); // both scripts arrive before the session asks
  const scope = new Scope('warm road workers'), allocator = new ResidencyAllocator(), layout = roadSignPaintLayout(signs);
  const grain = startRoadGrain(scope, allocator, 'home'), job = startRoadSigns(scope, allocator, 'home', signs);
  if (grain === undefined || job === undefined) throw new Error('Missing preparation');
  try {
    expect(roadWorkerCounts()).toEqual({ made: 2, warm: 0 }); expect(workers).toHaveLength(2);
    expect(grain.loaded()).toBe(true); expect(job.loaded()).toBe(true);
    expect(nth(0).sent).toEqual(['asphalt', 'junction']); expect(nth(1).sent).toHaveLength(1);
    nth(1).hello(); // a stray hello after adoption is not a malformed plane
    expect(job.settled()).toBe(false);
    nth(1).reply({ width: layout.width, height: layout.height, pixels: new Uint8Array(layout.width * layout.height * 2) });
    await job.ready; expect(job.painted()).toBe(true);
  } finally { scope.dispose(); }
});

test('the seams step names its painter wait, gives a script-less painter up after the grace, and measures it', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const scope = new Scope('seams step'), allocator = new ResidencyAllocator(), layout = roadSignPaintLayout(signs);
  const grain = startRoadGrain(scope, allocator, 'home'), job = startRoadSigns(scope, allocator, 'home', signs);
  if (grain === undefined || job === undefined) throw new Error('Missing preparation');
  const lines: string[] = [], progress = { set: () => undefined, detail: (text: string) => { lines.push(text); } };
  try {
    nth(1).hello(); // the signs' script arrived; the grain's never does
    const wait = waitRoadPainters(scope, [{ ...grain, name: 'grain' }, { ...job, name: 'signs' }], progress);
    expect(lines).toEqual(['Road painters · grain script, signs painting · 0 s']);
    await vi.advanceTimersByTimeAsync(2000);
    nth(1).reply({ width: layout.width, height: layout.height, pixels: new Uint8Array(layout.width * layout.height * 2) });
    await vi.advanceTimersByTimeAsync(ROAD_WORKER_SCRIPT_GRACE_MS - 2000);
    const result = await wait;
    expect(lines).toContain('Road painters · grain script, signs painting · 1 s');
    expect(lines.at(-1)).toBe('Road painters · grain script · 4 s');
    expect(grain.settled()).toBe(true); expect(grain.painted()).toBe(false); expect(nth(0).terminated).toBe(1);
    expect(result.waitedMs).toBe(ROAD_WORKER_SCRIPT_GRACE_MS);
    expect(result.painters.map(row => [row.name, row.outcome, row.scriptMs === null])).toEqual([['grain', 'script-late', true], ['signs', 'worker', false]]);
    expect(result.painters[1]?.waitedMs).toBe(2000);
    expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[grid\] seams step waited 5\.0 s on road painters: grain script-late, script unanswered; signs worker, script 0\.0 s$/u));
  } finally { scope.dispose(); }
});

test('settled painters cost the step nothing and the card is left alone', async () => {
  const scope = new Scope('no wait'), lines: string[] = [];
  const result = await waitRoadPainters(scope, [], { set: () => undefined, detail: (text: string) => { lines.push(text); } });
  expect(result).toEqual({ waitedMs: 0, painters: [] }); expect(lines).toEqual([]); scope.dispose();
});
