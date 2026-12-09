import type { TickBand, TickRate } from '../app/scheduler';
import { fnv1a32 } from '@wildshard/format/seededRng';

/**
 * The distance bands the page updates creatures on, as pure data and arithmetic shared by the page and the renderer-free
 * host (SF72): the page's `TickScheduler` (app/scheduler.ts) and `CreatureBodies` (physics/creatures.ts) run on these
 * functions, and `SimHost.useBodyBands` (sim.ts) runs the same ones on its fixed step, so a headless witness moves a far
 * herd exactly as often as the page does.
 *
 * - **Cadence:** a tick rate is a list of bands by distance to the player (3D). The scheduler's 'ai' rate decides at
 *   20 Hz and updates the body every frame within 60 m, decides at 10 Hz and updates the body every other frame
 *   ('half', the two frames' time as one step) to 160 m, and pauses both beyond (the time away is discarded, never
 *   replayed on return).
 * - **Physics body:** a live, un-driven creature gains a physics body (a creature `CharacterMotor`) within 45 m of the
 *   player (horizontal distance) and loses it past 55 m; far creatures move without collision.
 */

/** One subject's clock on one tick rate: the page scheduler's per-subject brain or body clock, plain JSON values. */
export interface TickClock { elapsed: number; credit: number; frame: number; dt: number; last: number; due: boolean; tickFrame: number; damage?: number }

/** The scheduler's 'ai' rate (also 'npc'): decisions 20 Hz / 10 Hz / paused, the body every frame / 'half' / paused. */
export const AI_TICK_RATE: TickRate = { bands: [
  { upTo: 60, brainHz: 20, body: 'frame' },
  { upTo: 160, brainHz: 10, body: 'half' },
  { upTo: Infinity, brainHz: 'paused', body: 'paused' },
] };
/** A pinned, driven or fight-scripted subject: it decides and moves every frame at any distance. */
export const ALWAYS_TICK_RATE: TickRate = { bands: [{ upTo: Infinity, brainHz: Infinity, body: 'frame' }] };
const activeBodyBand: TickBand = { upTo: Infinity, brainHz: Infinity, body: 'frame' };
/** The scheduler's built-in rates by id; a level's tier `ticks` add to or replace them. */
export const DEFAULT_TICK_RATES: readonly (readonly [string, TickRate])[] = [
  ['always', ALWAYS_TICK_RATE], ['ai', AI_TICK_RATE], ['npc', AI_TICK_RATE],
  ['fx', { bands: [{ upTo: 120, brainHz: 30, body: 'frame' }, { upTo: Infinity, brainHz: 'paused', body: 'paused' }] }],
  ['weather', { bands: [{ upTo: Infinity, brainHz: 10, body: 'frame' }] }],
];

/** The creature manager's 'legacy' rate (AnimalManager.configureTicks), set over any level override: a self-thinking
 *  species' decisions at 10 Hz and its body every frame at any distance. */
export const LEGACY_TICK_RATE: TickRate = { bands: [{ upTo: Infinity, brainHz: 10, body: 'frame' }] };

/** Refuse a rate whose bands do not rise strictly, with a positive rate each, up to an unbounded last band. */
export function checkTickRate(id: string, rate: TickRate): void {
  let previous = -Infinity;
  for (const band of rate.bands) {
    if (!(band.upTo > previous) || (band.brainHz !== 'paused' && !(band.brainHz > 0))) throw new Error(`Invalid tick rate: ${id}`);
    previous = band.upTo;
  }
  if (previous !== Infinity) throw new Error(`Tick rate must cover every distance: ${id}`);
}

/** A subject's fresh clock: it starts one frame ago (`time - frameDt`), so its first step is one frame, never a catch-up. */
export function freshClock(time: number, frameDt: number): TickClock {
  return { elapsed: 0, credit: 0, frame: -1, dt: 0, last: time - frameDt, due: false, tickFrame: -1 };
}

/** The scheduler's distance: straight-line 3D from the player. */
export function tickDistance(at: { readonly x: number; readonly y: number; readonly z: number }, player: { readonly x: number; readonly y: number; readonly z: number }): number {
  return Math.hypot(at.x - player.x, at.y - player.y, at.z - player.z);
}

/** The first band covering `distance` (undefined only for a rate that `checkTickRate` refuses). */
export function bandAt(rate: TickRate, distance: number): TickBand | undefined {
  for (const entry of rate.bands) if (distance < entry.upTo) return entry;
  return undefined;
}

/** Two points a band distance runs between: `tickDistance(at, player)`, measured only as exactly as a band edge needs. */
export interface BandSpan { readonly at: { readonly x: number; readonly y: number; readonly z: number }; readonly player: { readonly x: number; readonly y: number; readonly z: number } }

/** The edge margin, relative to a squared edge: far wider than the few ulps the squared sum and the portable hypot err by. */
const EDGE_MARGIN = 1e-9;

/**
 * `bandAt(rate, tickDistance(span.at, span.player))`, the same band bit for bit, without the portable hypot (QA 2026-11-23
 * row 2b, opus-perf1: one zone's story asked ~6M of them). The squared sum decides an edge it clears by more than
 * `EDGE_MARGIN`; a sum that close to an edge, an edge outside the safe square range, or a non-finite sum asks the exact
 * distance. Both read the same three differences, and the sum of squares and the hypot each stay within a few ulps of the
 * true length, so outside the margin they fall on the same side of every edge.
 */
export function bandBetween(rate: TickRate, span: BandSpan): TickBand | undefined {
  const { at, player } = span, dx = at.x - player.x, dy = at.y - player.y, dz = at.z - player.z;
  const squared = dx * dx + dy * dy + dz * dz;
  if (squared < Infinity) {
    for (const entry of rate.bands) {
      const edge = entry.upTo;
      if (edge === Infinity) return entry;
      const edgeSquared = edge * edge;
      if (!(edge > 0 && edgeSquared > 1e-280 && edgeSquared < 1e300)) break;
      if (squared < edgeSquared * (1 - EDGE_MARGIN)) return entry;
      if (!(squared > edgeSquared * (1 + EDGE_MARGIN))) break;
    }
  }
  return bandAt(rate, tickDistance(at, player));
}

/**
 * Advance one clock to frame `frame` at time `time` (s) and return its step (s; 0 = not due this frame). A clock asked
 * twice in one frame answers the first step again, unless `urgent` (an interrupt: it wakes decisions at once, without
 * catching up time spent paused). A brain is due once its credit reaches one period of its band's rate (the remainder
 * carried); a 'frame' body every frame; a 'half' body every other frame, its step the time since its last update; a
 * paused clock discards the time and starts again one frame's step after the pause.
 * A supplied stable body identity splits unstarted half-body wakes by parity;
 * existing positive tickFrame phases, decision clocks and the save shape stay intact.
 * maximumBrainHz caps the same decision credit by authored cadence; body clocks are unchanged.
 */
export function tickClock(state: TickClock, band: TickBand, body: boolean, time: number, frame: number, urgent: boolean, bodyIdentity?: string, maximumBrainHz?: number): number {
  if (state.frame === frame && !urgent) return state.dt;
  const step = time - state.last;
  state.last = time;
  const brainHz = band.brainHz === 'paused' ? 0 : Math.min(band.brainHz, maximumBrainHz ?? Infinity);
  const paused = body ? band.body === 'paused' : brainHz === 0;
  if (paused) { state.elapsed = 0; state.credit = 0; state.tickFrame = -1; }
  else { state.elapsed += step; state.credit += step; }
  state.frame = frame; state.dt = 0; state.due = false;
  // Only an unstarted half-body clock chooses a phase. Zero-time warm-up
  // does not choose it; restored positive tickFrame values retain their phase.
  if (body && band.body === 'half' && state.tickFrame < 0 && state.elapsed > 0
    && bodyIdentity !== undefined && (fnv1a32(bodyIdentity) & 1) !== 0) state.tickFrame = frame - 1;
  if (urgent || (!paused && (body ? band.body === 'frame' || state.tickFrame < 0 || frame - state.tickFrame >= 2 : state.credit + 1e-9 >= 1 / brainHz))) {
    state.due = urgent || state.elapsed > 0; state.dt = state.elapsed; state.elapsed = 0;
    if (state.due) state.tickFrame = frame;
    state.credit = urgent || body || brainHz === 0 || brainHz === Infinity ? 0
      : Math.max(0, state.credit - Math.floor((state.credit + 1e-9) * brainHz) / brainHz);
  }
  return state.dt;
}

/** A creature gains its physics body within this horizontal distance of the player (m). */
export const CREATURE_BODY_NEAR = 45;
/** … and loses it past this one (m): the 10 m between keeps a creature at the edge from churning colliders. */
export const CREATURE_BODY_FAR = 55;

/** The physics body LOD's distance: horizontal, from the player. */
export function creatureBodyDistance(at: { readonly x: number; readonly z: number }, player: { readonly x: number; readonly z: number }): number {
  return Math.hypot(at.x - player.x, at.z - player.z);
}

/** Whether a creature holds a physics body after this sync: gained live, un-driven and within NEAR; lost dead, driven or past FAR. */
export function keepsCreatureBody(has: boolean, live: boolean, driven: boolean, distance: number): boolean {
  return has ? !(!live || distance > CREATURE_BODY_FAR || driven) : live && distance < CREATURE_BODY_NEAR && !driven;
}

/** `keepsCreatureBody(has, true, false, creatureBodyDistance(at, player))` for a live, undriven body, the same answer bit for
 *  bit, without the portable hypot unless the squared distance lies within `EDGE_MARGIN` of its edge (as `bandBetween`). */
export function keepsLiveCreatureBody(has: boolean, at: { readonly x: number; readonly z: number }, player: { readonly x: number; readonly z: number }): boolean {
  const dx = at.x - player.x, dz = at.z - player.z, squared = dx * dx + dz * dz;
  const edge = has ? CREATURE_BODY_FAR : CREATURE_BODY_NEAR, edgeSquared = edge * edge;
  if (squared < edgeSquared * (1 - EDGE_MARGIN)) return true;
  if (squared > edgeSquared * (1 + EDGE_MARGIN)) return false;
  return keepsCreatureBody(has, true, false, creatureBodyDistance(at, player));
}

/** The page's creature body capsule for a body of these dimensions and scale (CreatureBodies' motor recipe). */
export function creatureBodyShape(dims: { readonly bodyRadius: number; readonly bodyHalfLen: number; readonly bodyY: number }, scale: number): { radius: number; height: number; step: number; maxClimbDeg: number; snap: number } {
  const radius = Math.max(0.12, Math.min(0.9, Math.min(dims.bodyRadius, dims.bodyHalfLen) * scale));
  return { radius, height: Math.max(radius * 2 + 0.05, (dims.bodyY + dims.bodyRadius) * scale), step: 0.3 * Math.max(1, scale), maxClimbDeg: 45, snap: 0.3 };
}

/** One host body's band row: its rate id and its brain and body clocks. */
export interface BandRow { rate: string; brain: TickClock; body: TickClock }
/** A host's band state as plain JSON (SimSnapshot.bands). */
export interface BandsState { rates: number; time: number; frame: number; frameDt: number; rows: ({ id: string } & BandRow)[] }
/** A held row also keeps its rate's table, so choosing its band looks nothing up (never saved). */
interface HeldRow extends BandRow { readonly table: TickRate }

/**
 * Per-body band clocks for a fixed-step host (the page scheduler's rates plus the creature manager's 'legacy'), keyed by stable body id (serializable, unlike the page scheduler's
 * object-keyed subjects). Each `beginTick` is one page frame; a body that changes rate id starts a fresh clock, as a
 * page subject that switches cadence does.
 */
export class BodyBandClocks {
  private readonly rates = new Map<string, TickRate>(DEFAULT_TICK_RATES);
  private readonly rows = new Map<string, HeldRow>();
  private readonly contract: number;
  private time = 0;
  private frame = 0;
  private frameDt = 0;
  constructor(overrides: Readonly<Record<string, TickRate>> = {}) {
    for (const [id, rate] of Object.entries(overrides)) { checkTickRate(id, rate); this.rates.set(id, { bands: structuredClone(rate.bands) }); }
    this.rates.set('legacy', LEGACY_TICK_RATE);
    this.contract = fnv1a32(JSON.stringify([...this.rates].sort(([a], [b]) => a.localeCompare(b)), (_key, value: unknown) => value === Infinity ? 'infinity' : value));
  }
  /** One frame of `dt` seconds. */
  beginTick(dt: number): void { this.time += dt; this.frameDt = dt; this.frame++; }
  has(rate: string): boolean { return this.rates.has(rate); }
  // QA 2026-11-23 row 2 (opus-qa1): every body and brain asks this each tick, so it makes no object or closure (one zone's
  // story asked it ~500k times)
  private row(id: string, rate: string): HeldRow {
    const held = this.rows.get(id);
    // A held row's rate is always a known one (every row is made or restored on a known rate), so only a new row asks.
    if (held?.rate === rate) return held;
    const table = this.rates.get(rate);
    if (table === undefined) throw new Error(`Unknown tick rate: ${rate}`);
    const row = { rate, table, brain: freshClock(this.time, this.frameDt), body: freshClock(this.time, this.frameDt) }; this.rows.set(id, row);
    return row;
  }
  private band(row: HeldRow, distance: number | BandSpan): TickBand {
    const band = typeof distance === 'number' ? bandAt(row.table, distance) : bandBetween(row.table, distance);
    if (band === undefined) throw new Error(`Uncovered tick distance: ${row.rate}`);
    return band;
  }
  /** Reuse the existing clock decision when the same body and rate ask again this frame. */
  settledBodyDt(id: string, rate: string, active: boolean): number | undefined {
    const row = this.rows.get(id);
    if (row?.rate !== rate || row.body.frame !== this.frame || (active && row.body.dt === 0)) return undefined;
    return active ? Math.min(row.body.dt, this.frameDt) : row.body.dt;
  }
  /** `settledBodyDt`, else `bodyDt`, on one row lookup (QA 2026-11-23 row 2b, opus-perf1: a host asks every body ~3 times a tick). */
  settledOrBodyDt(id: string, rate: string, distance: number | BandSpan, active: boolean): number {
    const held = this.rows.get(id);
    if (held?.rate !== rate) return this.bodyStep(this.row(id, rate), id, distance, active);
    if (held.body.frame !== this.frame || (active && held.body.dt === 0)) return this.bodyStep(held, id, distance, active);
    return active ? Math.min(held.body.dt, this.frameDt) : held.body.dt;
  }
  /** This frame's body step for `id` at `distance` (m, or the span it runs) on `rate`; 0 = paused or the off frame of 'half'. */
  bodyDt(id: string, rate: string, distance: number | BandSpan, active = false): number {
    return this.bodyStep(this.row(id, rate), id, distance, active);
  }
  private bodyStep(row: HeldRow, id: string, distance: number | BandSpan, active: boolean): number {
    const dt = tickClock(row.body, active ? activeBodyBand : this.band(row, distance), true, this.time, this.frame,
      active && row.body.frame === this.frame && row.body.dt === 0, id);
    // A newly started attack/impulse never consumes time owed by a previous dormant body phase.
    return active ? Math.min(dt, this.frameDt) : dt;
  }
  /** This frame's decision step for `id`; `urgent` (a hit, a lost sight line) wakes it now. The step is taken (consumed). */
  takeBrainDt(id: string, rate: string, distance: number | BandSpan, urgent: boolean, maximumHz?: number, damage?: number): number {
    if (maximumHz !== undefined && !(maximumHz > 0)) throw new RangeError('Invalid authored decision frequency');
    if (damage !== undefined && !Number.isFinite(damage)) throw new RangeError('Invalid decision damage wake');
    const row = this.row(id, rate);
    const hit = damage !== undefined && (row.brain.damage === undefined || damage > row.brain.damage);
    if (hit) row.brain.damage = damage;
    const dt = tickClock(row.brain, this.band(row, distance), false, this.time, this.frame, urgent || hit, undefined, maximumHz);
    row.brain.dt = 0; row.brain.due = false;
    return hit && dt === 0 ? this.frameDt : dt;
  }
  /** Upgrade an unbanded fixed-step save from its actual last tick; no controller, body or RNG work runs. */
  adoptFixedTick(tick: number, subjects: readonly { id: string; rate: string; divisor: number; damage?: number | undefined }[]): void {
    if (!Number.isSafeInteger(tick) || tick < 0 || new Set(subjects.map(row => row.id)).size !== subjects.length
      || subjects.some(row => !this.has(row.rate) || !Number.isInteger(row.divisor) || row.divisor < 1 || 60 % row.divisor !== 0
        || (row.damage !== undefined && !Number.isFinite(row.damage)))) throw new RangeError('Invalid unbanded cadence continuation');
    this.time = tick / 60; this.frame = tick; this.frameDt = 1 / 60; this.rows.clear();
    for (const subject of subjects) {
      const row = this.row(subject.id, subject.rate), remainder = tick % subject.divisor;
      row.brain.last = this.time; row.brain.frame = tick; row.brain.tickFrame = tick - remainder;
      row.brain.credit = remainder / 60; row.brain.elapsed = remainder / 60;
      if (subject.damage !== undefined) row.brain.damage = subject.damage;
      row.body.last = this.time; row.body.frame = tick; row.body.tickFrame = tick;
    }
  }
  forget(id: string): void { this.rows.delete(id); }
  snapshot(): BandsState {
    return { rates: this.contract, time: this.time, frame: this.frame, frameDt: this.frameDt,
      rows: [...this.rows].map(([id, row]) => ({ id, rate: row.rate, brain: { ...row.brain }, body: { ...row.body } })) };
  }
  /** Exact restore; `ids` are the bodies the host holds. A different rate table, an unknown body or rate refuses. */
  restore(saved: BandsState, ids: ReadonlySet<string>): void {
    if (saved.rates !== this.contract || !Number.isSafeInteger(saved.frame) || saved.frame < 0 || saved.rows.some((row) => !ids.has(row.id) || !this.rates.has(row.rate)
      || row.body.damage !== undefined || (row.brain.damage !== undefined && (!Number.isFinite(row.brain.damage) || row.brain.damage > saved.time * 1000 + 1e-6))
      || [row.brain, row.body].some((clock) => clock.frame > saved.frame || clock.tickFrame > saved.frame || clock.last > saved.time))
      || new Set(saved.rows.map((row) => row.id)).size !== saved.rows.length) throw new RangeError('Incompatible body band continuation');
    this.time = saved.time; this.frame = saved.frame; this.frameDt = saved.frameDt;
    this.rows.clear();
    for (const { id, rate, brain, body } of saved.rows) {
      const table = this.rates.get(rate);
      if (table === undefined) throw new RangeError('Incompatible body band continuation');
      this.rows.set(id, { rate, table, brain: { ...brain }, body: { ...body } });
    }
  }
}
