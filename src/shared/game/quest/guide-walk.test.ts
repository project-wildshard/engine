import { expect, test } from 'vitest';
import { GUIDE_EVENT, guideStep, type GuideWalkRow, type GuideWalkState } from './guideWalk';

// HOST-AUDIT HA19 (Wave 2): a quest guide's walk, decided on the page ten times a second
const row: GuideWalkRow = { path: [[0, 0], [0, 40], [0, 80]], first: 70, near: 16, past: 4, trot: 1.3, gone: 1.1 };

test('a guide wakes near its first point, trots when the player comes, fades and stands at the next point, and is done past the last', () => {
  const walk: GuideWalkState = { i: 0, mode: 0, elapsed: 0 }, at = { x: 0, z: 0 };
  const step = (player: { x: number; z: number }, dt = 0.1): number => guideStep(row, walk, true, dt, player, at);
  expect(step({ x: 0, z: -90 })).toBe(GUIDE_EVENT.none);
  expect(walk.mode).toBe(0);
  // within `first` of the first point: it stands there, facing the player
  expect(step({ x: 0, z: -60 })).toBe(GUIDE_EVENT.appear);
  expect(walk).toMatchObject({ i: 0, mode: 1 });
  expect(step({ x: 0, z: -40 })).toBe(GUIDE_EVENT.none);
  // within `near`: it trots, and after `trot` seconds it fades toward the next point
  expect(step({ x: 0, z: -10 })).toBe(GUIDE_EVENT.none);
  expect(walk.mode).toBe(2);
  let event: number = GUIDE_EVENT.none, steps = 0;
  while (event === GUIDE_EVENT.none && steps++ < 100) event = step({ x: 0, z: -10 });
  expect(event).toBe(GUIDE_EVENT.fade);
  expect(walk).toMatchObject({ i: 1, mode: 3 });
  // gone `gone` seconds, then it stands again at the next point
  event = GUIDE_EVENT.none; steps = 0;
  while (event === GUIDE_EVENT.none && steps++ < 100) event = step({ x: 0, z: -10 });
  expect(event).toBe(GUIDE_EVENT.again);
  expect(walk).toMatchObject({ i: 1, mode: 1, elapsed: 0 });
  // `past` m nearer the last point than it stands: it trots on though the player is far from it
  at.z = 40;
  expect(step({ x: 30, z: 75 })).toBe(GUIDE_EVENT.none);
  expect(walk.mode).toBe(2);
  const until = (want: number, player: { x: number; z: number }): void => {
    let seen: number = GUIDE_EVENT.none, k = 0;
    while (seen !== want && k++ < 100) seen = step(player);
    expect(seen).toBe(want);
  };
  until(GUIDE_EVENT.fade, { x: 30, z: 75 });
  expect(walk).toMatchObject({ i: 2, mode: 3 });
  at.z = 80;
  until(GUIDE_EVENT.again, { x: 0, z: 70 });
  expect(walk).toMatchObject({ i: 2, mode: 1 });
  event = GUIDE_EVENT.none; steps = 0;
  while (event === GUIDE_EVENT.none && steps++ < 100) event = step({ x: 0, z: 70 });
  expect(event).toBe(GUIDE_EVENT.done);
  expect(walk).toMatchObject({ i: 0, mode: 0 });
});

test('off, a standing guide is cancelled and starts again from its first point; an idle one is not', () => {
  const walk: GuideWalkState = { i: 0, mode: 0, elapsed: 0 }, at = { x: 0, z: 0 };
  expect(guideStep(row, walk, false, 0.1, { x: 0, z: 0 }, at)).toBe(GUIDE_EVENT.none);
  expect(guideStep(row, walk, true, 0.1, { x: 0, z: -20 }, at)).toBe(GUIDE_EVENT.appear);
  expect(guideStep(row, walk, false, 0.1, { x: 0, z: -20 }, at)).toBe(GUIDE_EVENT.cancel);
  expect(walk).toMatchObject({ i: 0, mode: 0 });
  // on the frame it wakes, the first point is where it stands (not the body it has not yet)
  expect(guideStep(row, walk, true, 0.1, { x: 0, z: -5 }, { x: 500, z: 500 })).toBe(GUIDE_EVENT.appear);
  expect(walk.mode).toBe(2);
});

test('a path of no point is refused', () => {
  expect(() => guideStep({ ...row, path: [] }, { i: 0, mode: 0, elapsed: 0 }, true, 0.1, { x: 0, z: 0 }, { x: 0, z: 0 })).toThrow(/one point/u);
});
