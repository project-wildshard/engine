import { expect, test } from 'vitest';
import { parseQuestSpawnPage } from '@wildshard/format/questSteps';
import { tableQuestSpawn } from '../src/shared/game/quest/tableSpawns';
import { tableContracts } from '../src/shared/game/quest/tableContracts';

// HOST-AUDIT HA19 (lane ha19, format 0.117): a quest composition's spawns and contract board as quest table rows. The
// page reads the very spawn rows a zone's runtime file held, less the puff look, and the board its contracts file.
const RUNTIME_SPAWNS = { quest: 'wardens-hollow', script: 'pine.night', channel: 1, limit: { phone: 3, desktop: 4 },
  complete: [{ flag: 'errand:done', effects: [{ kind: 'flag', flag: 'errand:done' }, { kind: 'toast', text: 'The wheel turns' }, { kind: 'sting', name: 'chunk' }] }],
  cues: [{ id: 1, kind: 'sound', name: 'thrall_call' }, { id: 4, kind: 'puff' }],
  puffs: { color: [0.55, 0.7, 0.62], count: 3, height: 1, burst: [1.2, 3.4, 0.8, 0.8] } };
const TABLE_SPAWN = { id: 'night', quest: 'wardens-hollow', script: 'pine.night', channel: 1, limit: { phone: 3, desktop: 4 },
  complete: RUNTIME_SPAWNS.complete, cues: [{ id: 1, sound: 'thrall_call' }, { id: 4 }] };

test('HA19 spawns: a table spawn is the runtime file\'s spawns as the page read them, less the puff look', () => {
  const { puffs: _puffs, ...page } = parseQuestSpawnPage(RUNTIME_SPAWNS);
  expect(tableQuestSpawn({ quests: { spawns: [TABLE_SPAWN] } }, 'night')).toEqual(page);
});

test('HA19 spawns: a spawn the table does not declare refuses by name', () => {
  expect(() => tableQuestSpawn({ quests: { spawns: [TABLE_SPAWN] } }, 'day')).toThrow(/table spawn day/u);
  expect(() => tableQuestSpawn({ quests: {} }, 'night')).toThrow(/table spawn night/u);
});

test('HA19 contracts: the board is the quest table\'s one contracts row', () => {
  const board = { id: 'lodge', store: 'lodge' };
  expect(tableContracts({ quests: { contracts: [board] } })).toBe(board);
  expect(() => tableContracts({ quests: {} })).toThrow(/contracts/u);
});
