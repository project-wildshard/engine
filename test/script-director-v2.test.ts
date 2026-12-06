// WASM-HOST H13: the Driftwood finale director ported to ABI v2 (fixtures/numeric-ports/director.v2.as) publishes the
// same events as its ABI v0 build through the real DirectorLane, tick for tick, across a snapshot and restore; and its
// save holds four state slots instead of the v0 guest's memory checkpoint (the H7 player-doc measurement).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseDirector, type DirectorEvent } from '@wildshard/format/director';
import { DirectorLane } from '../src/shared/game/plugin/director';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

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
/** WASM-HOST H13: what the ABI v0 build published (sha256 of the events' JSON, before and after the restore) and its save's
 * length at tick 130, recorded before the engine stopped running ABI v0. */
const V0_RECORDED = { first: 'adfe510846ab60d987af5f5139ea46efb961e48604845aeda01e6452a250b199',
  rest: 'a3f3bdf35cd5e1816dca7b1fb14a69445c69a0323fe1bc03dfa869c9952f71f3', save: 132_610 };
const digest = (events: readonly DirectorEvent[]): string => hash(new TextEncoder().encode(JSON.stringify(events)));
const v2Bytes = async (): Promise<Uint8Array> => numericGuest('director', { 'director.ts': read('director.v2.as') });

test('the v2 director publishes the same events as v0, through a snapshot and restore', async () => {
  const b = lane(await v2Bytes());
  const first = play(b, 0, 100);
  expect(digest(first)).toBe(V0_RECORDED.first);
  const d = lane(await v2Bytes());
  d.restore(b.snapshot());
  const rest = play(d, 100, 260);
  expect(digest(rest)).toBe(V0_RECORDED.rest);
  expect([...first, ...rest].map(row => row.key)).toEqual(['captain.wake', 'captain.dead', 'reward.start', 'reward.finish']);
});

test('the v2 director save holds its state slots, not guest memory', async () => {
  const b = lane(await v2Bytes());
  play(b, 0, 130);
  const v0 = V0_RECORDED.save, v2 = b.snapshot().length;
  // Measured 2026-12-06: v0 132,610 characters, v2 1,508 (contract, world and four slots).
  expect(v2).toBeLessThan(2000);
  expect(v0).toBeGreaterThan(10 * v2);
});
