import {afterEach, expect, test, vi} from 'vitest';
import type {Page} from 'playwright';
import {legacyDouble} from '@wildshard/engine/test/FakeGame';
import {frameStall, LIVE_FRAME_GUARD_MS, untilLiveFrames} from '../src/scripts/parity/boot-smoke.mjs';

afterEach(() => { vi.useRealTimers(); });

/** A page whose app clock ticks once every `everyMs` (0: never), read the way bootObservation reads it. */
function pacedPage(everyMs: number, from = 19): Page {
  const started = Date.now();
  const frame = () => everyMs === 0 ? from : from + Math.floor((Date.now() - started) / everyMs);
  const evaluate = vi.fn(() => Promise.resolve({fatal: [], frame: frame()}));
  return legacyDouble<Page>({evaluate: evaluate as unknown as Page['evaluate']});
}

test('a frame stall is a frame standing still past the guard, reset by each new frame', () => {
  const stalled = frameStall(60_000);
  expect(stalled(19, 0)).toBe(false);
  expect(stalled(19, 60_000)).toBe(false);
  expect(stalled(20, 60_001)).toBe(false);
  expect(stalled(20, 120_001)).toBe(false);
  expect(stalled(20, 120_002)).toBe(true);
});

test('nightly 46766461409: ten live frames at one every 9.5 s pass, past the old 90 s entry deadline', async () => {
  vi.useFakeTimers();
  const done = untilLiveFrames(pacedPage(9_500), [], 19, 10, 'ten live gameplay frames');
  let settled = false;
  void done.then(() => { settled = true; });
  await vi.advanceTimersByTimeAsync(90_000);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(6_000);
  await done;
});

test('a page that stops drawing fails on the hang guard, naming it', async () => {
  vi.useFakeTimers();
  const done = untilLiveFrames(pacedPage(0), [], 19, 10, 'ten live gameplay frames');
  const refused = expect(done).rejects.toThrow(`Boot hang: ten live gameplay frames: no new frame in ${LIVE_FRAME_GUARD_MS / 1000} s`);
  await vi.advanceTimersByTimeAsync(LIVE_FRAME_GUARD_MS + 500);
  await refused;
});
