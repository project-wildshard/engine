// ONE-FORMAT OF19d: Dunes rev 5's quest page summons the Matriarch, whom the plan's owner row names (her flag, fact and coins)
// and a declared boss encounter fights. The page binds no fight for her, so the summon is the server's; the page threw
// "Quest summon requires its actual encounter" and never entered (wildshard prepare on rev 5, a5de2fff5).
// HOST-AUDIT HA2: the page's own keeper fight is retired, so every summon is a declared encounter's.
import { expect, test } from 'vitest';
import { requireSummonEncounter } from '../src/client/game/shardfile/clientQuestPage';

const encounters = [{ entity: 'sunscar.matriarch' }];

test('a declared encounter is summoned on the wire', () => {
  expect(() => requireSummonEncounter('sunscar.matriarch', encounters)).not.toThrow();
});

test('a summon of nothing refuses', () => {
  expect(() => requireSummonEncounter('nobody', encounters)).toThrow('Quest summon requires its actual encounter');
  expect(() => requireSummonEncounter('keeper.boss', [])).toThrow('Quest summon requires its actual encounter');
});
