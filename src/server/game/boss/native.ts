/** HOST-AUDIT HA18 (the ground brain lane): the native ground boss is its encounter brain (groundBrain.ts); the old
 * `boss.ground` host (installGroundBoss over phasedBossRoaming's goals and core) is gone. What stays here is what the
 * quest book and the proofs read of an installed fight: its state and bodies, and its reward. */
import type { SimHost } from '@wildshard/engine/sim';
import { groundBrainOf, takeBookedBossReward } from './groundBrain';

/** A fight's decision mode names by step (its roaming row's `decision.modes`), as its install read them. */
const modes = new WeakMap<SimHost, Map<string, readonly string[]>>();
/** Book a ground fight's mode names, so its observation names its mode. */
export function bookGroundBossModes(host: SimHost, id: string, names: readonly string[]): void {
  const book = modes.get(host) ?? new Map<string, readonly string[]>(); book.set(id, [...names]); modes.set(host, book);
}

/** Read-only facts of an installed ground fight, by its fight step. */
interface NativeGroundBossObservation {
  readonly boss: { readonly state: string; readonly phase: number; readonly attempts: number };
  /** the body and thralls, and what the brain's memory says of the fight: its mode (by the decision's mode names), its
   *  opening, its root rings */
  readonly fight: { readonly body: string | null; readonly mode: string; readonly open: number;
    readonly rings: readonly { readonly r: number; readonly on: boolean; readonly delay: number }[];
    readonly adds: readonly { readonly a: string; readonly mode: string }[] };
}
/** The ground fight on its step, as its brain runs it. */
export function nativeGroundBossObservation(host: SimHost, id: string): NativeGroundBossObservation | undefined {
  const brain = groundBrainOf(host, id); if (brain === undefined) return undefined;
  // J295 (lane f114): the memory columns and adds as they stand, not `fight.continuation()`: that also serialises the
  // body's decision row, which a read never needs (the King proof read it twice a tick: 6.5 s of its 19)
  const { boss, fight } = brain.encounter, memory = fight.lane.memory();
  const names = brain.brain.memory.map(slot => slot.field), mem = (name: string): number => memory[names.indexOf(name)] ?? 0;
  // a thrall's mode is its list row's (`add.<k>.handle` names it): 1 charging, else approaching
  const addMode = (handle: number): string => {
    for (let k = 0; k < mem('adds.n'); k++) if (mem(`add.${String(k)}.handle`) === handle) return mem(`add.${String(k)}.mode`) === 1 ? 'charge' : 'approach';
    return 'approach';
  };
  const rings: { r: number; on: boolean; delay: number }[] = [];
  for (let i = 0; names.includes(`ring.${String(i)}.r`); i++) rings.push({ r: mem(`ring.${String(i)}.r`), on: mem(`ring.${String(i)}.on`) === 1, delay: mem(`ring.${String(i)}.delay`) });
  return { boss: { state: boss.state, phase: boss.phase, attempts: boss.attempts },
    fight: { body: fight.body()?.entityId ?? null, mode: modes.get(host)?.get(id)?.[mem('mode')] ?? String(mem('mode')), open: mem('open'), rings,
      adds: fight.adds().map(add => ({ a: add.entityId, mode: addMode(fight.addHandle(add)) })) } };
}
/** Resolve a ground fight's reward by its declared step: its brain booked it. */
export function takeNativeBossReward(host: SimHost, id: string, eye: { x: number; y: number; z: number }): boolean {
  return takeBookedBossReward(host, id, eye);
}
