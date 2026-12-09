/**
 * DL21: a boot that stops moving gets a named way out instead of a silent dead card. The composition root
 * (src/client/app/entry.ts `start`) watches its selected-shard start with `watchStuckStep`: the loading card's progress (its step,
 * setup share and bytes read, `progressOfCard`) is read every second, and once none of it has moved for `boundMs` the
 * watch calls `stalled` once with the step it is stuck on (the root opens the fatal modal, whose RELOAD HERE is the retry
 * under the shared reload budget, src/client/engine/core/reloadGuard.ts). A settled start, either way, ends the watch; a start
 * that throws names the step it died on (`stuckMessage`). A boot that waits on the player (the card's PLAY is up: Developer
 * ▸ Hold at loading screen, src/client/engine/ui/Loading.ts `waitForPlay`) is not stuck: no time counts while it waits, and
 * the bound starts over when loading goes on (Jake, 2026-11-10: "When the play button is ready, you don't need this error state").
 */
import { diagnosticNow } from '../../../shared/engine/core/clock';

/** How long the card may show no progress at all before the boot is called stuck: a phone-link step still moves its
 *  bytes counter well inside this, so only a hang trips it. */
export const STUCK_STEP_MS = 60_000;

/**
 * QA 11-19 row 17 (Jake: "There's no like error model of worst case here"): each step's own deadline, well before the fatal
 * bound. A step with no progress for its deadline gets the slow card (Retry, Exit to title, a connection check) and a
 * non-fatal report, so a stuck entry is never silent; the fatal card still follows at `STUCK_STEP_MS`. Steps that may sit
 * still for a while on a slow phone (a shader link, the first frame, a seat in the world) get longer.
 */
export const SLOW_STEP_MS = 20_000;
const SLOW_STEPS: Readonly<Record<string, number>> = { shaders: 30_000, worldPrograms: 30_000, firstFrame: 30_000, worldFrame: 30_000, readyFrame: 30_000, server: 30_000 };
/** The slow card's deadline for `step` (its `stage:` or `admission.` prefix dropped). */
export function slowStepMs(step: string): number {
  const bare = step.replace(/^(?:stage:|admission\.)/u, '');
  return SLOW_STEPS[bare] ?? SLOW_STEPS[step] ?? SLOW_STEP_MS;
}

/** What the watch reads each second: the step, a signature of its progress, and whether the boot waits on the player
 *  (`player`: PLAY is up, so the next move is theirs and no stall can be the boot's). */
export interface StuckProgress { readonly step: string; readonly signature: string; readonly player?: boolean }

/** The watch's ports: the card's progress, a clock (default the diagnostic clock), a repeating timer and the stall's
 *  handler. */
export interface StuckStepPorts {
  readonly progress: () => StuckProgress;
  readonly now?: () => number;
  readonly every: (ms: number, run: () => void) => () => void;
  readonly stalled: (step: string, stuckMs: number) => void;
  /** Whether the page is hidden now (default never): a hidden page's seconds never count (QA 11-19 row 17) */
  readonly hidden?: () => boolean;
  /** QA 11-19 row 17: the step passed its own deadline (`slowStepMs`) with no progress; once per stretch of no progress */
  readonly slow?: (step: string, stuckMs: number) => void;
  /** progress came back after `slow`, or the start settled: the slow card goes */
  readonly recovered?: () => void;
  /** a step's slow deadline (default `slowStepMs`) */
  readonly slowMs?: (step: string) => number;
}

/** Watch `started` until it settles; calls `stalled` at most once. Returns the stop. */
export function watchStuckStep(started: Promise<unknown>, ports: StuckStepPorts, boundMs: number = STUCK_STEP_MS): () => void {
  const now = ports.now ?? diagnosticNow;
  let last = ports.progress().signature, stuck = 0, looked = now(), live = true, slowShown = false;
  const deadline = ports.slowMs ?? slowStepMs;
  const recover = (): void => { if (slowShown) { slowShown = false; ports.recovered?.(); } };
  const tick = (): void => {
    if (!live) return;
    const { step, signature, player = false } = ports.progress(), at = now();
    // Only seconds the watch could see count: a gap past two ticks is the page itself blocked (hosted SwiftShader held
    // One zone's main thread ~23 s, 44272554796; a second zone's props read "no progress for 61 s", 44276449981), not a stopped boot.
    const watched = Math.min(at - looked, 2000);
    looked = at;
    // a backgrounded page (a phone's app switcher, a locked screen) is not a stopped boot: its seconds never count
    if (ports.hidden?.() === true) return;
    // a wait on the player holds the bound at zero; whatever follows it gets the whole bound again
    if (player || signature !== last) { last = signature; stuck = 0; recover(); return; }
    stuck += watched;
    if (!slowShown && ports.slow !== undefined && stuck >= Math.min(deadline(step), boundMs - 1000)) { slowShown = true; ports.slow(step, stuck); }
    if (stuck < boundMs) return;
    stop();
    ports.stalled(step, stuck);
  };
  const cancel = ports.every(1000, tick);
  function stop(): void { if (live) { live = false; cancel(); recover(); } }
  void started.then(stop, stop);
  return stop;
}

/** What of the loading card the watch reads (an element's `dataset`). */
export interface StuckCard { readonly dataset: Readonly<Record<string, string | undefined>> }
/** The loading card's progress: its step (`data-step`), and a signature that changes whenever the step, the setup share,
 *  the verified bytes read, the files done or the bytes streamed (`data-streamed-bytes`: a part's chunks as they arrive,
 *  before its members verify, src/client/game/boot/spawnDownload.ts) do, and each beat of a wait for a seat in a full world
 *  (`data-seat-wait`, J178: that wait is the world's, and no hang). A card whose PLAY is up (`data-ready`, set only while
 *  Loading waits for PLAY) waits on the player, as a page with its recovery page or Name prompt up does. No card: the boot is
 *  still in its modules. */
export function progressOfCard(card: StuckCard | null, page?: Pick<ParentNode, 'querySelector'>): StuckProgress {
  // A mounted recovery page has already replaced the loader with an actionable explanation.
  // Its owner removes the marker on recovery/disposal; a badge or an ordinary pending boot never owns this wait.
  // QA 11-16 mini row 85: the Name prompt a joining page shows (namePrompt.ts `askNameToJoin`, inside the "server" step) waits on
  // the player too: a minute spent typing a Name is no hang, and it tripped the watchdog on the hosted iOS Simulator.
  const recovery = page !== undefined && page.querySelector('[data-boot-wait="recovery"], [data-boot-wait="player"]') !== null;
  if (card === null) return { step: 'modules', signature: 'modules', ...(recovery ? { player: true } : {}) };
  const data = card.dataset, step = data['step'] ?? 'modules';
  return { step, signature: [step, data['setup'] ?? '', data['readBytes'] ?? '', data['spawnFilesDone'] ?? '', data['streamedBytes'] ?? '', data['seatWait'] ?? ''].join('|'),
    player: data['ready'] === 'true' || recovery };
}

/** The fatal modal's line for a stuck or failed boot: the step it stopped on, then what happened. */
export function stuckMessage(step: string, what: { readonly stuckMs: number } | { readonly error: unknown }): string {
  if ('stuckMs' in what) return `The game stopped loading at step "${step}" (no progress for ${Math.round(what.stuckMs / 1000)} s)`;
  const error = what.error;
  return `The game failed to start at step "${step}" (${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})`;
}

/** What the card shows that a report needs (S4): its data and, when it has them, its step rows (`.ws-load-log`). */
export interface StuckReportCard extends StuckCard { readonly rows?: readonly string[] }
/** The browser facts a stall depends on: the link's effective type and the page's visibility. */
export interface StuckEnvironment { readonly connection?: string | undefined; readonly visibility?: string | undefined }
const count = (value: string | undefined): number | null => {
  if (value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
/**
 * SENTRY-TRIAGE S4: why a start stopped, attached to the stuck or failed start's report: the card's step, its last 8
 * rows, spawn files done and total, bytes read and streamed, the link and visibility. Small and explicit (no storage).
 */
export function stuckContext(card: StuckReportCard | null, environment: StuckEnvironment = {}): Record<string, unknown> {
  const data = card?.dataset ?? {};
  return {
    step: data['step'] ?? 'modules',
    // a row may name a file by its address: drop every query and fragment, so no token or id leaves the page (Codex, J206)
    rows: (card?.rows ?? []).slice(-8).map((row) => row.replaceAll(/[?#]\S*/gu, '').slice(0, 160)),
    filesDone: count(data['spawnFilesDone']), filesTotal: count(data['spawnFilesTotal']),
    readBytes: count(data['readBytes']), streamedBytes: count(data['streamedBytes']), setup: count(data['setup']),
    connection: environment.connection ?? 'unknown', visibility: environment.visibility ?? 'unknown',
  };
}
/** The live card as a StuckReportCard: its dataset and the text of its step rows. */
export function reportCardOf(card: HTMLElement | null): StuckReportCard | null {
  if (card === null) return null;
  const rows = [...card.querySelectorAll<HTMLElement>('.ws-load-log > *')].map((row) => (row.textContent ?? '').replaceAll(/\s+/gu, ' ').trim()).filter((text) => text !== '');
  return { dataset: card.dataset, rows };
}
