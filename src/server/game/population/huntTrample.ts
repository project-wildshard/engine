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

/** HOST-AUDIT HA17 (lane ha17-8): the trample brain's names. The zone's module (its pasture) runs the group step, so
 *  its row declares no batch: one call carries the header as its observations and at most 8 bodies as candidates, and
 *  answers at most its output capacity (32 by default), each channel once. So a call carries 8 slots (spare ones empty
 *  frames, which the module reads as no body) and each slot has its
 *  own 4 channels (radius, strength, push x, z), written only for a body that presses (radius absent: none). A body of
 *  no trampling kind carries no radius field (frames are finite). */
const SLOTS = 8;
type HuntBodyWord = keyof typeof HUNT_TRAMPLE.in;
/** The brain's names: its signal, the header's fields, each body's fields (by its word), each slot's channels. */
export interface HuntTrampleBrainNames {
  readonly signal: string; readonly slots: number;
  readonly fields: { readonly minSpeed: string; readonly range: string; readonly fullSpeed: string; readonly body: Readonly<Record<HuntBodyWord, string>> };
  /** Each slot's channels: radius, strength, push x, push z. */
  readonly channels: readonly (readonly [string, string, string, string])[];
}
export const HUNT_TRAMPLE_BRAIN: HuntTrampleBrainNames = {
  signal: 'huntTrample', slots: SLOTS,
  fields: {
    minSpeed: 'huntMinSpeed', range: 'huntRange', fullSpeed: 'huntFullSpeed',
    body: { radius: 'huntRadius', alive: 'huntAlive', speed: 'huntSpeed', scale: 'huntScale', x: 'huntX', z: 'huntZ', yaw: 'huntYaw', playerX: 'huntPlayerX', playerZ: 'huntPlayerZ' },
  },
  channels: Array.from({ length: SLOTS }, (_, slot): readonly [string, string, string, string] =>
    [`huntTrample${String(slot)}Radius`, `huntTrample${String(slot)}Strength`, `huntTrample${String(slot)}X`, `huntTrample${String(slot)}Z`]),
};
/** What a trample brain is called through: the zone module's return projection (or a test's). */
export interface HuntTrampleProgram {
  readonly project: (signal: string, observations: Readonly<Record<string, number>>, random?: undefined, candidates?: readonly Readonly<Record<string, number>>[]) => Readonly<Record<string, number>>;
}
/** The law a brain answers: the bodies 8 a call, in body order, outputs back in place. */
export function brainHuntTrampleLaw(program: HuntTrampleProgram): HuntTrampleLaw {
  const { header: H, in: I, out: O, head, stride } = HUNT_TRAMPLE, { fields: F, channels } = HUNT_TRAMPLE_BRAIN;
  const observations: Record<string, number> = { [F.minSpeed]: 0, [F.range]: 0, [F.fullSpeed]: 0 };
  return { trample: (words, count) => {
    if (!Number.isSafeInteger(count) || count < 0 || count > HUNT_TRAMPLE.bodies || words.length < head + count * stride) throw new Error('Invalid hunt trample batch');
    const word = (at: number): number => words[at] ?? Number.NaN;
    observations[F.minSpeed] = word(H.minSpeed); observations[F.range] = word(H.range); observations[F.fullSpeed] = word(H.fullSpeed);
    for (let start = 0; start < count; start += SLOTS) {
      const candidates: Record<string, number>[] = [];
      for (let body = start; body < Math.min(count, start + SLOTS); body++) {
        const at = head + body * stride, radius = word(at + I.radius);
        candidates.push({ ...Number.isNaN(radius) ? {} : { [F.body.radius]: radius }, [F.body.alive]: word(at + I.alive), [F.body.speed]: word(at + I.speed),
          [F.body.scale]: word(at + I.scale), [F.body.x]: word(at + I.x), [F.body.z]: word(at + I.z), [F.body.yaw]: word(at + I.yaw),
          [F.body.playerX]: word(at + I.playerX), [F.body.playerZ]: word(at + I.playerZ) });
      }
      const bodies = candidates.length;
      // the last call's spare slots go as empty frames: a module reads all 8 and finds no body there
      while (candidates.length < SLOTS) candidates.push({});
      const values = program.project(HUNT_TRAMPLE_BRAIN.signal, observations, undefined, candidates);
      candidates.slice(0, bodies).forEach((_, slot) => {
        const at = head + (start + slot) * stride, [radius = '', strength = '', x = '', z = ''] = channels[slot] ?? [];
        if (values[radius] === undefined) { words[at + O.push] = 0; return; }
        const need = (channel: string): number => {
          const value = values[channel];
          if (value === undefined || !Number.isFinite(value)) throw new Error(`The hunt trample brain left ${channel} unanswered`);
          return value;
        };
        words[at + O.push] = 1; words[at + O.radius] = need(radius); words[at + O.strength] = need(strength); words[at + O.vx] = need(x); words[at + O.vz] = need(z);
      });
    }
  } };
}

let lent: (() => HuntTrampleLaw) | undefined;
/** A test lends the hunt a trample law: every wildlife frame that stands while it is lent asks it, in place of its own
 *  loop. Returns the call that takes it back. */
export function lendHuntTrampleLaw(law: () => HuntTrampleLaw): () => void {
  if (lent !== undefined) throw new Error('A hunt trample law is already lent');
  lent = law;
  return () => { lent = undefined; };
}
/** The law a wildlife frame stands with: a lent one, else its own (the plan's brain, HA17 ha17-8), else none (the frame's
 *  own loop, the `riding.hunt` host's). */
export function standingHuntTrampleLaw(own?: () => HuntTrampleLaw): HuntTrampleLaw | null { return lent !== undefined ? lent() : own === undefined ? null : own(); }
