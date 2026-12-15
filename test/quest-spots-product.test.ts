import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { questSpotPlaces } from '../src/server/game/quest/questSpots';

// HOST-AUDIT HA19 (lane pine-ship): a zone built with its quest spots placed (format 0.116) against the same zone built
// with its spots file: the composition reads the very same places from the table and the tags as from the file. It runs
// where both builds are named (WS_QUESTS_ON, WS_QUESTS_OFF, built folders); CI has no placed build until one uploads.
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'];
const FILE = 'quests/native-spots.json';

test.skipIf(ON === undefined || OFF === undefined)('HA19 spots: the placed build reads the spots file\'s places, key for key', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  expect(on.hasFile(FILE), 'the placed build ships no spots file').toBe(false);
  const book = on.section('quests/quests') as { quests: { spots: Parameters<typeof questSpotPlaces>[0] } };
  const placed = questSpotPlaces(book.quests.spots, on.section('world/tags'));
  const file = JSON.parse(new TextDecoder().decode(await off.file(FILE))) as Record<string, unknown>;
  const { version: _version, profile: _profile, notice: _notice, ...spots } = file;
  expect(JSON.stringify(placed)).toBe(JSON.stringify(spots));
});
