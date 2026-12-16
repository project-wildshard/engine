import { expect, test } from 'vitest';
import { brainHuntTrampleLaw, HUNT_TRAMPLE, HUNT_TRAMPLE_BRAIN } from '../src/server/game/population/huntTrample';
import { huntTrampleReference } from './helpers/huntTrampleReference';

// HOST-AUDIT HA17 (lane ha17-8): the trample brain's call shape. The pasture module runs the group step, so its row cannot
// declare a batch (format: a batch beside `groups` is refused); one call carries the header and at most 8 candidates, and
// answers at most its output capacity (pasture's 32; the format's cap is 128), each channel once. 64 bodies at 4 channels
// (256) fit no single call, so the law asks 8 bodies a call, 4 channels a slot (32), only for a body that presses.
const OUTPUTS = 32;
function words(count: number, seed: number): Float64Array {
  const { header: H, in: I, head, stride } = HUNT_TRAMPLE, out = new Float64Array(head + HUNT_TRAMPLE.bodies * stride);
  let s = seed; const next = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  out[H.minSpeed] = 1.5; out[H.range] = 60; out[H.fullSpeed] = 9;
  for (let body = 0; body < count; body++) {
    const at = head + body * stride;
    out[at + I.radius] = next() < 0.2 ? Number.NaN : 0.5 + next(); out[at + I.alive] = next() < 0.1 ? 0 : 1; out[at + I.speed] = next() * 12;
    out[at + I.scale] = 0.8 + next() * 0.5; out[at + I.x] = next() * 400 - 200; out[at + I.z] = next() * 400 - 200; out[at + I.yaw] = next() * 14 - 7;
    out[at + I.playerX] = next() * 100 - 50; out[at + I.playerZ] = next() * 100 - 50;
  }
  return out;
}
/** A program that answers the brain's signal as the AS twin must: the reference over each candidate, channels by slot. */
function referenceProgram(seen: { calls: number; most: number }) {
  const reference = huntTrampleReference(), { header: H, in: I, out: O, head, stride } = HUNT_TRAMPLE, { fields: F } = HUNT_TRAMPLE_BRAIN;
  return { project: (signal: string, observations: Readonly<Record<string, number>>, _random?: unknown, candidates: readonly Readonly<Record<string, number>>[] = []) => {
    expect(signal).toBe(HUNT_TRAMPLE_BRAIN.signal); expect(candidates.length).toBeLessThanOrEqual(8);
    for (const frame of [observations, ...candidates]) for (const value of Object.values(frame)) expect(Number.isFinite(value)).toBe(true);
    const local = new Float64Array(head + candidates.length * stride);
    local[H.minSpeed] = observations[F.minSpeed] ?? Number.NaN; local[H.range] = observations[F.range] ?? Number.NaN; local[H.fullSpeed] = observations[F.fullSpeed] ?? Number.NaN;
    candidates.forEach((frame, slot) => {
      const at = head + slot * stride;
      for (const key of Object.keys(I) as (keyof typeof I)[]) local[at + I[key]] = frame[F.body[key]] ?? Number.NaN;
    });
    reference.trample(local, candidates.length);
    const values: Record<string, number> = {};
    candidates.forEach((_, slot) => {
      const at = head + slot * stride;
      if (local[at + O.push] !== 1) return;
      const [r, s, x, z] = HUNT_TRAMPLE_BRAIN.channels[slot] ?? ['', '', '', ''];
      values[r] = local[at + O.radius] ?? 0; values[s] = local[at + O.strength] ?? 0; values[x] = local[at + O.vx] ?? 0; values[z] = local[at + O.vz] ?? 0;
    });
    seen.calls++; seen.most = Math.max(seen.most, Object.keys(values).length);
    return values;
  } };
}

test('HA17 hunt: the trample brain fits pasture\'s call (8 bodies, 32 channels at most)', () => {
  expect(HUNT_TRAMPLE_BRAIN.slots).toBe(8);
  expect(HUNT_TRAMPLE_BRAIN.slots * 4).toBeLessThanOrEqual(OUTPUTS);
  expect(new Set(HUNT_TRAMPLE_BRAIN.channels.flat()).size).toBe(HUNT_TRAMPLE_BRAIN.slots * 4);
  expect(HUNT_TRAMPLE.bodies * 4).toBeGreaterThan(128);
});

test('HA17 hunt: the trample brain answers every body as the reference, a call per 8', () => {
  for (const count of [0, 1, 8, 9, 37, 64]) {
    const seen = { calls: 0, most: 0 }, law = brainHuntTrampleLaw(referenceProgram(seen)), mine = words(count, count + 7), theirs = mine.slice();
    law.trample(mine, count); huntTrampleReference().trample(theirs, count);
    const { out: O, head, stride } = HUNT_TRAMPLE;
    for (let body = 0; body < count; body++) {
      const at = head + body * stride, push = theirs[at + O.push];
      expect(mine[at + O.push], `push ${String(body)}`).toBe(push);
      if (push === 1) for (const offset of [O.radius, O.strength, O.vx, O.vz]) expect(Object.is(mine[at + offset], theirs[at + offset]), `body ${String(body)} word ${String(offset)}`).toBe(true);
    }
    expect(seen.calls).toBe(Math.ceil(count / 8));
    expect(seen.most).toBeLessThanOrEqual(OUTPUTS);
  }
  expect(() => { brainHuntTrampleLaw(referenceProgram({ calls: 0, most: 0 })).trample(new Float64Array(3), 65); }).toThrow('Invalid hunt trample batch');
});

test('HA17 hunt: a brain that answers half a press is refused', () => {
  const law = brainHuntTrampleLaw({ project: () => ({ [HUNT_TRAMPLE_BRAIN.channels[0]?.[0] ?? '']: 1 }) }), batch = words(1, 3);
  batch[HUNT_TRAMPLE.head + HUNT_TRAMPLE.in.radius] = 1; batch[HUNT_TRAMPLE.head + HUNT_TRAMPLE.in.alive] = 1;
  expect(() => { law.trample(batch, 1); }).toThrow('The hunt trample brain left');
});
