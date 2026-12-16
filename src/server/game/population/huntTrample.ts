// HOST-AUDIT HA17 (lane ha17-7): the hunt's per-body trample law, batched over packed words. Each frame the `riding.hunt`
// host's wildlife frame (NativeWildlifeFrame) walks every manager body: a body of a trampling kind, alive, moving at
// least the row's speed and within its range of the nearest player presses the grass under it (radius by its scale,
// strength by its speed, the push along its heading). It keeps no memory and reads only each body's own words, so one
// call answers every body (up to 64, the manager's limit), outside any group step, and its AS twin is that one call.
// With no law lent the frame runs its own loop, unchanged.

/** The words: a header (the row), then each body's (`in`, what the frame packs; `out`, what the law writes). A body of
 *  no trampling kind has a NaN radius; flags are 0 or 1. */
export const HUNT_TRAMPLE = {
  header: { minSpeed: 0, range: 1, fullSpeed: 2 },
  in: { radius: 0, alive: 1, speed: 2, scale: 3, x: 4, z: 5, yaw: 6, playerX: 7, playerZ: 8 },
  out: { push: 9, radius: 10, strength: 11, vx: 12, vz: 13 },
  head: 3, stride: 14,
  /** The manager's body limit (nativeManager POP_BODY_MAX). */
  bodies: 64,
} as const;

/** A batched trample law: the header and `count` bodies, outputs written in place. */
export interface HuntTrampleLaw { readonly trample: (words: Float64Array, count: number) => void }

let lent: (() => HuntTrampleLaw) | undefined;
/** A test lends the hunt a trample law: every wildlife frame that stands while it is lent asks it, in place of its own
 *  loop. Returns the call that takes it back. */
export function lendHuntTrampleLaw(law: () => HuntTrampleLaw): () => void {
  if (lent !== undefined) throw new Error('A hunt trample law is already lent');
  lent = law;
  return () => { lent = undefined; };
}
/** The law a wildlife frame stands with: a lent one, else none (its own loop). */
export function standingHuntTrampleLaw(): HuntTrampleLaw | null { return lent === undefined ? null : lent(); }
