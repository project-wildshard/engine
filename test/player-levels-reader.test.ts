// HOST-AUDIT HA30: the engine reads `player/levels`: the level and its band, the XP into it and to the next, the con
// colour against a foe's level, and what each source earns.
import { expect, test } from 'vitest';
import type { PlayerLevels } from '@wildshard/format/playerLevels';
import { bandOf, conOf, levelReading, xpAward } from '../src/shared/game/systems/playerLevels';

const ROW: PlayerLevels = { version: 1, top: 4, xp: [100, 250, 500],
  bands: [{ id: 'novice', from: 1, label: 'Novice' }, { id: 'adept', from: 3, label: 'Adept' }],
  con: [{ diff: -5, colour: 0x808080, label: 'trivial' }, { diff: 0, colour: 0xffffff, label: 'even' }, { diff: 3, colour: 0xff0000, label: 'deadly' }],
  sources: [{ kind: 'kill', xp: 10, scale: 'level' }, { kind: 'quest', xp: 50 }] };

test('the level, band and XP into it and to the next; the top has no next', () => {
  expect(levelReading(ROW, 0)).toEqual({ level: 1, band: ROW.bands?.[0], into: 0, next: 100 });
  expect(levelReading(ROW, 120)).toEqual({ level: 2, band: ROW.bands?.[0], into: 20, next: 150 });
  expect(levelReading(ROW, 260)).toMatchObject({ level: 3, into: 10, next: 250 });
  expect(levelReading(ROW, 9000)).toMatchObject({ level: 4, next: null });
  expect(bandOf(ROW, 3)?.id).toBe('adept');
});

test('con colours by level difference, and XP by source', () => {
  expect([conOf(ROW, -9), conOf(ROW, -1), conOf(ROW, 0), conOf(ROW, 5)].map(con => con?.label)).toEqual(['trivial', 'trivial', 'even', 'deadly']);
  expect([xpAward(ROW, 'kill', 3), xpAward(ROW, 'quest', 9), xpAward(ROW, 'craft')]).toEqual([30, 50, 0]);
});
