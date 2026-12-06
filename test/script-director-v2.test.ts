// WASM-HOST H13: the Driftwood finale director ported to ABI v2 (fixtures/numeric-ports/director.v2.as) publishes the
// same events as its ABI v0 build through the real DirectorLane, tick for tick, across a snapshot and restore; and its
// save holds four state slots instead of the v0 guest's memory checkpoint (the H7 player-doc measurement).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseDirector, type DirectorEvent } from '@wildshard/format/director';
import { DirectorLane } from '../src/shared/game/plugin/director';
import { frozenLegacyGuest, numericGuest } from './fixtures/sdk-built/scriptGuests';

const read = (name: string): string => readFileSync(new URL(`./fixtures/numeric-ports/${name}`, import.meta.url), 'utf8');
const declaration = parseDirector(JSON.parse(read('director.json')));
const hash = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const lane = (bytes: Uint8Array): DirectorLane => new DirectorLane({ ...declaration, module: hash(bytes) }, bytes, 77);

/** The finale: the altar lights at tick 30, the captain dies at 90, the player walks into the reward ring after. */
function observation(tick: number): Record<string, number> {
  const near = tick >= 120;
  return { altar: tick >= 30 ? 1 : 0, dead: tick >= 90 ? 1 : 0, seen: 0, 'player-x': near ? 2 : 40, 'player-z': 0, 'reward-x': 0, 'reward-z': 0 };
}
function play(director: DirectorLane, from: number, to: number): DirectorEvent[] {
  const out: DirectorEvent[] = [];
  for (let tick = from; tick < to; tick++) {
    out.push(...director.step(tick, observation(tick), tick === 0 ? 0 : 1 / 10));
    if (tick === 60) out.push(...director.dispatch(observation(tick)));
  }
  return out;
}
const v0Bytes = async (): Promise<Uint8Array> => frozenLegacyGuest(read('director.v0.as'), { maximumPages: 1, sources: { 'wildshard-director.ts': read('wildshard-director.ts') } });
const v2Bytes = async (): Promise<Uint8Array> => numericGuest('director', { 'director.ts': read('director.v2.as') });

test('the v2 director publishes the same events as v0, through a snapshot and restore', async () => {
  const [a, b] = [lane(await v0Bytes()), lane(await v2Bytes())];
  const first = [play(a, 0, 100), play(b, 0, 100)];
  expect(first[1]).toEqual(first[0]);
  const [c, d] = [lane(await v0Bytes()), lane(await v2Bytes())];
  c.restore(a.snapshot()); d.restore(b.snapshot());
  const rest = [play(c, 100, 260), play(d, 100, 260)];
  expect(rest[1]).toEqual(rest[0]);
  expect([...first[0], ...rest[0]].map(row => row.key)).toEqual(['captain.wake', 'captain.dead', 'reward.start', 'reward.finish']);
});

test('the v2 director save holds its state slots, not guest memory', async () => {
  const [a, b] = [lane(await v0Bytes()), lane(await v2Bytes())];
  play(a, 0, 130); play(b, 0, 130);
  const v0 = a.snapshot().length, v2 = b.snapshot().length;
  // Measured 2026-12-06: v0 132,610 characters, v2 1,508 (contract, world and four slots).
  expect(v2).toBeLessThan(2000);
  expect(v0).toBeGreaterThan(10 * v2);
});
