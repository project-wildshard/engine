// oxlint-disable-next-line import/no-nodejs-modules -- node's strict deep equality is the fast path of a per-tick compare.
import { isDeepStrictEqual } from 'node:util';
import { expect } from 'vitest';

/** J295 (lane f114): `toEqual`'s verdict on two worlds' views, fast when they are strictly equal. A room compare checks
 *  every body every tick; strictly equal implies `toEqual` passes, so only a difference pays for `toEqual`, which keeps
 *  its verdict and its message. */
export function expectSame(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected)) expect(actual, label).toEqual(expected);
}

/** J295 (lane f114): a room play cut to one file's share of CI's 60 s a file (a play is ~1.8 ms a world a tick on the
 *  MacBook and ~5x that on CI). `start`: the old world plays alone to this tick, then the brain's world stands from its
 *  save (a room saved before the switch, the `across` path each elite's saves test proves) and the two go on tick for
 *  tick; `stop`: the play ends after this tick, with its story so far. Ticks are the pinned product's. */
export interface PlayCut { readonly start?: number; readonly stop?: number }

/** How long a world saved mid-fight and stood again plays on beside its source before it retires: 4 s. */
export const STOOD = 240;

/** Thrown by a play's step at its cut's `stop`; the play returns its story so far. */
export class PlayStopped extends Error {}
