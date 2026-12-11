// HOST-AUDIT Wave 3: a data cell (`openDataCell`, a shard with no native world) and `wildshard check`'s report world hand
// the server only the sections on format's `HEADLESS_CONTEXT_SECTIONS` (`folderHeadlessSections`). A section the data
// path reads that is not on the list is silently missing there, though a native world (which reads its whole product)
// has it: Dunes' respawn posts (`world/waypoints`) were refused by the check that way. This reads the data path's own
// source for every section it takes by name off a sections map, and holds the list to it.
// oxlint-disable-next-line import/no-nodejs-modules -- The guard reads the engine's own source files.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { HEADLESS_CONTEXT_SECTIONS } from '@wildshard/format/headlessSections';

/** The files whose `sections` are the carried headless map on a data cell: the shard sim and what it hands them to. */
const DATA_PATH = [
  'src/server/game/shard/simulation.ts',
  'src/server/game/shardfile/runtimeCreatures.ts',
  'src/server/game/shardfile/decisions.ts',
  'src/server/game/shardfile/borrowedDecisions.ts',
  'src/server/game/shardfile/simReads.ts',
  'src/server/game/shardfile/dataPerchBrains.ts',
  'src/shared/game/shardfile/shardVehicles.ts',
  'src/shared/game/shardfile/waypoints.ts',
];
/** Read off a carried map but never parsed by format's list: the engine forwards `server/plan` itself (HS6). */
const ENGINE_CARRIED = new Set(['server/plan']);
/** What format 0.111 (HOST-AUDIT Wave 3) adds to the list; the engine's pin to 0.111 empties this set. */
const FORMAT_0_111 = new Set(['world/waypoints', 'world/pages', 'actors/senses', 'player/levels', 'models/library', 'world/scenes']);
const READ = /sections\??\.(?:get|has)\('([a-z]+\/[a-z-]+)'\)/gu;

test('the headless list carries every section the data path reads by name', () => {
  const read = new Set(DATA_PATH.flatMap(file => [...readFileSync(file, 'utf8').matchAll(READ)].map(match => match[1] ?? '')));
  expect(read.size, 'the scan finds the readers').toBeGreaterThan(10);
  const carried = new Set<string>([...HEADLESS_CONTEXT_SECTIONS, ...ENGINE_CARRIED, ...FORMAT_0_111]);
  expect([...read].filter(name => !carried.has(name)).sort()).toEqual([]);
});
