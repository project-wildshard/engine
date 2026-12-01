// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { declaredGrapplePresentation } from './declaredGrapple';

/** QA 12-01 row 5 (t24's Nine Dragon review, at Jake's request): the grapple HUD read GRAPPLE READY with no ring locked, and the
 *  claw then missed seven times. A press with no hook in reach arms a blind shot (`lock` answers 'armed'), so only a locked hook's
 *  lines may say READY; the armed lines say no hook is locked. */
test('row 5: the HUD says READY only for a locked hook', () => {
  const { aim } = declaredGrapplePresentation('grapple');
  const unlocked = [aim.toasts.armedDesk, aim.toasts.armedTouch, aim.toasts.miss, aim.chip.candidate, ...Object.entries(aim.hints).filter(([key]) => key !== 'locked' && key !== 'zip').map(([, row]) => row.label)];
  expect(unlocked.filter(text => /\bready\b/iu.test(text))).toEqual([]);
  expect(aim.toasts.armedDesk).toMatch(/no hook locked/iu);
  expect(aim.toasts.armedTouch).toMatch(/no hook locked/iu);
});
