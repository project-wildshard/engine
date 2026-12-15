/**
 * HOST-AUDIT HA18 (lane elites-4): a borrowed herd elite (Nalati's argymaq, the stallion of a herd the native groups
 * keep) run by an in-step encounter brain (format 0.116 `elite`) in place of its projection (NativeEliteProjection over
 * the admission program's tick). The group keeps the body, its states and its flight; the roster keeps the lair, the
 * bond and the adoption; this host keeps the lane's page view and hands the law's effects back to the roster. The law
 * keeps its ten-hertz clock, the lane, the run and the captured lane ends in its memory.
 *
 * Its one entry is `update`, each step the roster ticks it: `arg` is the group leader's state, by the projection row's
 * `states` (0: any other); `flag` is 1 engaged + 4 bonded + 8 the same leader + 16 phase two. The body is lent for the
 * call alone (the group's, never the fight's), so a save names none. Its views are effects: `signature`, `lead`, `adopt`.
 */
import * as v from 'valibot';
import { Vector3 } from 'three';
import { BRAIN_ENTRIES } from '@wildshard/format/encounterBrain';
import type { SimHost, SimValue } from '@wildshard/engine/sim';
import type { HuntBody } from '@wildshard/engine/ai/hunt';
import { brainFight, type BrainFightContinuation, type EncounterPorts } from '@wildshard/engine/ai/encounterBrain';
import type { EliteBrainLoan } from './eliteBrain';

/** The views a herd elite's brain names: its effects, in the order the roster takes them. */
export const HERD_VIEWS = ['signature', 'lead', 'adopt'] as const;
/** Its memory (`g.<name>`): the ten-hertz clock, the lane and run clocks, the last state, the lane's ends. */
export const HERD_MEMORY = ['el', 'lane', 'run', 'last', 'fx', 'fy', 'fz', 'tx', 'ty', 'tz'] as const;
/** Its flag bits beyond `engaged` (1). */
export const HERD_FLAGS = { engaged: 1, bonded: 4, same: 8, phase2: 16 } as const;

const finite = v.pipe(v.number(), v.finite()), point = v.tuple([finite, finite, finite]);
/** The projection's continuation, which a room saved before the switch carries. */
const OldProjection = v.strictObject({ laneT: finite, runT: finite, lastState: v.string(), elapsed: v.optional(finite, 0), laneFrom: point, laneTo: point });
const Saved = v.strictObject({ brain: v.unknown() });

/** The frame the roster samples (NativeEliteFrame). */
export interface HerdBrainFrame {
  readonly state: string; readonly phase2: boolean; readonly engaged: boolean; readonly bonded: boolean; readonly same: boolean; readonly health: number;
  readonly at: readonly [number, number, number]; readonly player: readonly [number, number, number];
}
/** The projection's surface, as the roster calls it. */
export interface HerdBrainProjection {
  readonly advance: (dt: number, frame: HerdBrainFrame, body: HuntBody) => Readonly<{ signature: boolean; lead: boolean; adopt: boolean }>;
  readonly lane: () => readonly [number, number, number, number, number, number] | null;
  readonly snapshot: () => SimValue;
  readonly prepareRestore: (input: unknown) => () => void;
  readonly restore: (input: unknown) => void;
}

/** HA18 (lane elites-4): a herd elite's law run by its brain; `states` is the projection row's. */
export function herdBrainProjection(host: SimHost, loan: EliteBrainLoan, states: Readonly<Record<string, number>>): HerdBrainProjection {
  const { brain } = loan;
  if (brain.elite !== true || !HERD_VIEWS.every(name => brain.views.includes(name))) throw new Error('A herd brain is an elite one, with its views');
  const effects = { signature: false, lead: false, adopt: false }, player = new Vector3();
  const refuse = (what: string) => (): never => { throw new Error(`A herd brain ${what}`); };
  const noop = (): void => undefined;
  const ports: EncounterPorts<HuntBody> = {
    arena: { floorAt: () => 0, pile: noop, clear: noop, drain: noop, inArena: () => true, seal: noop },
    body: { spawn: refuse('stands no body'), retire: refuse('retires no body'), bind: noop, ready: noop },
    spawnAdd: refuse('stands no adds'), player: { position: player, dash: refuse('throws no one') },
    hurt: refuse('hurts no one'), cut: () => false, hazard: noop, rng: refuse('draws nothing'), feed: noop,
    views: { signature: () => { effects.signature = true; }, lead: () => { effects.lead = true; }, adopt: () => { effects.adopt = true; } },
    rewardPoint: () => new Vector3(), respawnPoint: () => ({ pos: new Vector3(), yaw: 0 }),
  };
  const fight = brainFight({ brain, hazards: [], ground: 0 }, loan.program(host), host.rng.stream('ai'), ports);
  const column = (name: typeof HERD_MEMORY[number]) => {
    const found = fight.lane.column(`g.${name}`);
    if (found === undefined) throw new Error(`A herd brain keeps g.${name}`);
    return found;
  };
  const [laneT, fx, fz, tx, tz] = (['lane', 'fx', 'fz', 'tx', 'tz'] as const).map(column) as [ReturnType<typeof column>, ReturnType<typeof column>, ReturnType<typeof column>, ReturnType<typeof column>, ReturnType<typeof column>];
  const herd: HerdBrainProjection = {
    advance: (dt, frame, body) => {
      effects.signature = false; effects.lead = false; effects.adopt = false;
      player.set(...frame.player);
      const flag = (frame.engaged ? HERD_FLAGS.engaged : 0) + (frame.bonded ? HERD_FLAGS.bonded : 0) + (frame.same ? HERD_FLAGS.same : 0) + (frame.phase2 ? HERD_FLAGS.phase2 : 0);
      fight.adopt(body);
      try { fight.call(BRAIN_ENTRIES.update, states[frame.state] ?? 0, flag, dt); } finally { fight.release(); }
      return effects;
    },
    // the charge lane a page draws (behaviour/eliteViews.as): from its start to 3 m short of its target, 3 m wide, fading in
    lane: () => {
      const lane = laneT.get();
      if (lane <= 0) return null;
      const x = fx.get(), z = fz.get(), dx = tx.get() - x, dz = tz.get() - z, distance = Math.hypot(dx, dz) || 1, k = Math.max(0, distance - 3) / distance;
      return [x, z, x + dx * k, z + dz * k, 3, 0.55 * Math.min(1, lane * 2)];
    },
    snapshot: () => ({ brain: fight.continuation(() => { throw new Error('A herd brain keeps no body'); }) as unknown as SimValue }),
    prepareRestore: input => {
      // a room saved before the switch carries the projection's columns: they are the brain's memory
      let continuation: unknown;
      if (v.is(OldProjection, input)) {
        const old = v.parse(OldProjection, input), columns: Readonly<Record<typeof HERD_MEMORY[number], number>> = { el: old.elapsed, lane: old.laneT, run: old.runT,
          last: states[old.lastState] ?? 0, fx: old.laneFrom[0], fy: old.laneFrom[1], fz: old.laneFrom[2], tx: old.laneTo[0], ty: old.laneTo[1], tz: old.laneTo[2] };
        const memory = brain.memory.map(slot => { const value = slot.field.startsWith('g.') ? columns[slot.field.slice(2) as typeof HERD_MEMORY[number]] : undefined;
          if (value === undefined) throw new Error(`Herd brain memory ${slot.field} has no old column`); return value; });
        continuation = { version: 1, memory, king: null, adds: [], hazards: [], shield: false, hidden: false } satisfies BrainFightContinuation;
      } else continuation = v.parse(Saved, input).brain;
      return () => { fight.restore(continuation, () => null); };
    },
    restore: input => { herd.prepareRestore(input)(); },
  };
  return herd;
}
