// CI12 Nalati ghost riders (sp-x8's native tape): the elite readiness continues exactly from its checkpoint (snapshot /
// restore). (final-sweep: the patrol's old law and its checkpoint test are gone; its brain's saves are
// test/encounter-brain-timed-world-saved.test.ts's.)
import { expect, test } from 'vitest';
import { EliteReadiness, type EliteProjection } from '../src/shared/game/elites/eliteScript';

test('the elite readiness continues from its checkpoint exactly', () => {
  const decisions: EliteProjection = { project: (_signal, o) => ({ accept: Number((o['kills'] ?? 0) >= 5) }) };
  const row = { mode: 'script' as const, ready: 'ready', step: 'step', damage: 'damage', cues: {} };
  const a = new EliteReadiness(); let b: EliteReadiness | null = null;
  for (let f = 0; f < 400; f++) {
    const dt = f % 13 === 0 ? .09 : 1 / 30, kills = Math.floor(f / 40);
    a.observe(row, decisions, dt, kills);
    if (f === 177) { b = new EliteReadiness(); b.restore(a.snapshot()); continue; }
    b?.observe(row, decisions, dt, kills);
    if (b !== null) expect(b.snapshot()).toEqual(a.snapshot());
  }
  expect(a.eligible).toBe(true);
});
