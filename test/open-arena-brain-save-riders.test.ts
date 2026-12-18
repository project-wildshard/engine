import { expect, test } from 'vitest';
import { compare, savedAndReopened, titanData, unworded } from './fixtures/titanRoom';

// HOST-AUDIT HA18: the Storm Titan's room saved mid-fight and opened again: the brain plays on as the unbroken one.
test("HA18 titan room: saved in the riders' phase and opened again, the brain plays on as the unbroken one", async () => {
  const { unbroken, reopened } = await savedAndReopened(await titanData(), 'riders', 1200);
  expect(unbroken.some(row => / fight ph1 /.test(row) && / r[-\d]/.test(row))).toBe(true);
  expect(reopened.length).toBe(unbroken.length);
  compare(unworded(unbroken), unworded(reopened));
}, 300_000);
