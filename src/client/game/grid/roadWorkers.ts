import { Scope } from '@wildshard/engine/app/scope';
import { diagnosticNow } from '@wildshard/engine/core/clock';
import type { StepProgress } from '@wildshard/engine/boot/plan';
import { waitFor } from '@wildshard/engine/boot/waits';
import { isRoadWorkerLoaded } from './roadWorkerHello';

/**
 * The road's two painter workers (grain and signs) and when their scripts answered.
 *
 * A worker's script is a page file like any other: on a slow link it queued behind the spawn download and the road's
 * strip meshes (6.9 s on staging, past 30 s on a slower link), and the painters' 30 s deadlines ran from `new Worker`, so
 * "Terrain seams · 0 batches" sat out a deadline that only measured the network (project/journal 2026-12-11-page-entry).
 * Now a grid page starts both workers at its entry, before the spawn download (`warmRoadWorkers`), the preparations take
 * those (`roadWorker`), a painter's job deadline starts once its script answered, and the loading card names the wait.
 */
export type RoadWorkerKind = 'grain' | 'signs';
/** a road worker and when its script first answered (any message: its script's hello, roadWorkerHello.ts, or a reply) */
export interface RoadWorker { readonly worker: Worker; readonly loaded: Promise<void>; readonly started: number; loadedAt: number | null }
/** past this wait at the seams step, a painter whose script has not answered gives way to the original painting (ms) */
export const ROAD_WORKER_SCRIPT_GRACE_MS = 5000;
/** a painter's own deadline, from its script's answer (ms) */
export const ROAD_WORKER_JOB_MS = 30_000;
/** a backstop for a painter nobody waits on with a grace (the outer signs, in play): a script that never answers (ms) */
export const ROAD_WORKER_SCRIPT_MS = 120_000;

const warm = new Map<RoadWorkerKind, RoadWorker>();
let made = 0;

function create(kind: RoadWorkerKind): Worker {
  // literal `new Worker(new URL(...))` calls: the bundler emits each script from this pattern
  return kind === 'grain'
    ? new Worker(new URL('roadGrain.worker.ts', import.meta.url), { type: 'module', name: 'grid-road-grain' })
    : new Worker(new URL('roadSign.worker.ts', import.meta.url), { type: 'module', name: 'grid-road-signs' });
}
function start(kind: RoadWorkerKind): RoadWorker {
  const worker = create(kind); made++;
  let answered: (() => void) | undefined;
  const row: RoadWorker = { worker, started: diagnosticNow(), loadedAt: null, loaded: new Promise<void>(resolve => { answered = resolve; }) };
  // first listener on this worker, before any preparation's: the hello stops here and never reaches a painter's reply check
  const owner = new Scope(`road ${kind} worker hello`);
  owner.listen(worker, 'message', (event: MessageEvent<unknown>) => {
    owner.dispose();
    row.loadedAt = diagnosticNow(); answered?.(); answered = undefined;
    if (isRoadWorkerLoaded(event.data)) event.stopImmediatePropagation();
  });
  return row;
}

/** Start both scripts' fetch now (a grid page's entry, before its downloads); the session's preparations adopt them. */
export function warmRoadWorkers(): void {
  if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return;
  for (const kind of ['grain', 'signs'] as const) {
    if (warm.has(kind)) continue;
    try { warm.set(kind, start(kind)); } catch (error) { console.warn(`[grid] road ${kind} worker not started early:`, error); }
  }
}
/** The warmed worker of this kind, once, else a new one. */
export function roadWorker(kind: RoadWorkerKind): RoadWorker {
  const found = warm.get(kind);
  if (found !== undefined) { warm.delete(kind); return found; }
  return start(kind);
}
/** @internal tests: the workers started so far, and a clean pool */
export function roadWorkerCounts(): { readonly made: number; readonly warm: number } { return { made, warm: warm.size }; }
/** @internal tests */
export function resetRoadWorkers(): void { for (const row of warm.values()) row.worker.terminate(); warm.clear(); made = 0; }

function scriptMs(row: RoadWorker | undefined): number | null {
  return row === undefined || row.loadedAt === null ? null : row.loadedAt - row.started;
}

/** A painter's view for the seams step's wait. */
export interface RoadPainter {
  readonly ready: Promise<void>;
  /** whether its script has answered */
  readonly loaded: () => boolean;
  /** whether it is done (planes kept, or given up for the original painting) */
  readonly settled: () => boolean;
  /** whether the worker's planes were kept */
  readonly painted: () => boolean;
  /** give up on the worker: the original painting draws it */
  readonly abandon: (why: string) => void;
  /** its worker (undefined once never started) */
  readonly worker: RoadWorker | undefined;
}
/** One painter's line in the seams step's measurement (the session state's `roadPainters`). */
export interface RoadPainterWait { readonly name: string; readonly scriptMs: number | null; readonly waitedMs: number; readonly outcome: 'worker' | 'script-late' | 'original' }
/** the step's measured wait: how long the card sat on the painters, and each one's row */
export interface RoadPaintersWait { readonly waitedMs: number; readonly painters: readonly RoadPainterWait[] }

/**
 * The seams step's wait on its painters, named on the card ("Road painters · grain script, signs painting · 2 s") and
 * measured. A painter whose script has not answered gets `graceMs` more, then gives way to the original painting, which
 * the road always had; one whose script answered keeps its own job deadline.
 */
export async function waitRoadPainters(scope: Scope, painters: readonly (RoadPainter & { readonly name: string })[],
  progress: StepProgress | undefined, graceMs: number = ROAD_WORKER_SCRIPT_GRACE_MS): Promise<RoadPaintersWait> {
  const began = diagnosticNow(), waited = new Map<string, number>(), abandoned = new Set<string>();
  const open = painters.filter(row => !row.settled());
  const line = (): string => {
    const rows = open.filter(row => !row.settled()).map(row => `${row.name} ${row.loaded() ? 'painting' : 'script'}`);
    return `Road painters · ${rows.join(', ')} · ${String(Math.round((diagnosticNow() - began) / 1000))} s`;
  };
  const timers: ReturnType<Scope['timeout']>[] = [];
  if (open.length > 0) {
    progress?.detail(line());
    const tick = scope.interval(1000, () => { if (open.some(row => !row.settled())) progress?.detail(line()); });
    for (const row of open) {
      if (row.loaded()) continue;
      timers.push(scope.timeout(graceMs, () => {
        if (row.loaded() || row.settled()) return;
        abandoned.add(row.name); row.abandon(`worker script did not answer in ${String(graceMs / 1000)} s at the seams step`);
      }));
    }
    try {
      await Promise.all(open.map(async row => {
        await waitFor(`Grid road ${row.name}`, row.ready, 'worker'); waited.set(row.name, diagnosticNow() - began);
      }));
    } finally { scope.cancelTimer(tick); for (const timer of timers) scope.cancelTimer(timer); }
  }
  const result: RoadPaintersWait = { waitedMs: diagnosticNow() - began, painters: painters.map(row => ({
    name: row.name, waitedMs: waited.get(row.name) ?? 0, scriptMs: scriptMs(row.worker),
    outcome: abandoned.has(row.name) ? 'script-late' : row.painted() ? 'worker' : 'original' })) };
  if (result.waitedMs >= 1000 || abandoned.size > 0) {
    console.info(`[grid] seams step waited ${(result.waitedMs / 1000).toFixed(1)} s on road painters: ${result.painters.map(row =>
      `${row.name} ${row.outcome}, script ${row.scriptMs === null ? 'unanswered' : `${(row.scriptMs / 1000).toFixed(1)} s`}`).join('; ')}`);
  }
  return result;
}
