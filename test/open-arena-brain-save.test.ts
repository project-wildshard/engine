import { test } from 'vitest';
import { compare, pilot, resumed, side, titanData } from './fixtures/titanRoom';

// HOST-AUDIT HA18: the Storm Titan's room saved mid-fight and opened again (split from open-arena-brain-room.test.ts).
test('HA18 titan room: saved mid-fight and opened again, the brain plays on as the unbroken one', async () => {
  const data = await titanData(), unbroken = await side(data), a: string[] = [];
  try { pilot(unbroken, 6000, a); } finally { unbroken.live.dispose(); }
  // in the riders' phase and in the first phase's arrows
  const riders = a.findIndex(row => / fight ph1 /.test(row) && / r[-\d]/.test(row)), at = riders < 0 ? 3000 : Number(a[riders + 120]?.split(' ')[1] ?? 3000);
  // the page's words keep their own cadence outside the continuation, so a reopened world's lines are compared unworded
  const unworded = (rows: readonly string[]): string[] => rows.map(row => row.slice(0, row.lastIndexOf(' v')));
  for (const tick of [1500, at]) compare(unworded(a), unworded(await resumed(data, tick, 6000)));
}, 300_000);
