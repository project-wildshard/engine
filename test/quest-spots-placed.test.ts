import { expect, test } from 'vitest';
import { questSpotPlaces } from '../src/server/game/quest/questSpots';

// HOST-AUDIT HA19 (lane pine-ship, format 0.116): a quest composition's spots as quest table rows at `world/tags`
// points. Read with `placed`, they are the very places the old spots file held, key for key and number for number.
const TAGS = { tags: [{ id: 'quest.spot', meaning: 'a quest composition place' }], points: [
  { id: 'gate-lever', at: [-141.77, -2.48737, 66.891], yaw: -1.17, tags: ['quest.spot'] },
  { id: 'gate-lever.prompt', at: [-141.77, -1.88737, 66.891], tags: ['quest.spot'] },
  { id: 'token-1', at: [10, 1, 2], tags: ['quest.spot'] },
  { id: 'ranger', at: [-8.29, 5.19, -35.86], tags: ['quest.spot'] },
  { id: 'trader', at: [1, 2, 3], tags: ['quest.spot'] },
  { id: 'trader.prompt', at: [1.5, 2, 3.5], radius: 3.2, tags: ['quest.spot'] },
  { id: 'ranger.prompt', at: [-8.29, 5.19, -35.86], radius: 3.2, tags: ['quest.spot'] },
  { id: 'board', at: [-169.4, 0.9, -113.7], radius: 2.8, tags: ['quest.spot'] },
  { id: 'rifle', at: [-13.1, 5.09, -36.01], radius: 1.8, tags: ['quest.spot'] },
  { id: 'pond', at: [-63.2, -0.86, 103.5], radius: 2.8, tags: ['quest.spot'] },
  { id: 'zip', at: [35.3, 58.5, 209.7], radius: 2.3, tags: ['quest.spot'] },
  { id: 'zip.top', at: [35.2, 60.7, 209.3], tags: ['quest.spot'] },
  { id: 'zip.bottom', at: [4.2, 6.5, 21.6], tags: ['quest.spot'] },
  { id: 'zip.landing', at: [4, 3.28, 20], tags: ['quest.spot'] },
] };
const SPOTS = [
  { id: 'gate-lever', role: 'row', kind: 'lever', place: 'gate-lever', prompt: 'gate-lever.prompt' },
  { id: 'token-1', role: 'row', kind: 'pickup', place: 'token-1' },
  { id: 'ranger', role: 'person', kind: 'ranger', place: 'ranger', prompt: 'ranger.prompt' },
  { id: 'trader', role: 'person', kind: 'trader', place: 'trader', prompt: 'trader.prompt' },
  { id: 'board', role: 'board', place: 'board' },
  { id: 'pickup', role: 'pickup', place: 'rifle' },
  { id: 'pond', role: 'signal', place: 'pond' },
  { id: 'cable.prompt', role: 'cable.prompt', place: 'zip' },
  { id: 'cable.top', role: 'cable.top', place: 'zip.top' },
  { id: 'cable.bottom', role: 'cable.bottom', place: 'zip.bottom' },
  { id: 'cable.landing', role: 'cable.landing', place: 'zip.landing' },
] as const;
// The old file, as a zone's build wrote it (canonical: keys sorted)
const FILE = {
  board: { radius: 2.8, x: -169.4, y: 0.9, z: -113.7 },
  cable: { bottom: { x: 4.2, y: 6.5, z: 21.6 }, landing: { x: 4, y: 3.28, z: 20 }, prompt: { radius: 2.3, x: 35.3, y: 58.5, z: 209.7 }, top: { x: 35.2, y: 60.7, z: 209.3 } },
  people: [
    { at: { x: -8.29, y: 5.19, z: -35.86 }, kind: 'ranger', prompt: { radius: 3.2, x: -8.29, y: 5.19, z: -35.86 } },
    { at: { x: 1, y: 2, z: 3 }, kind: 'trader', prompt: { radius: 3.2, x: 1.5, y: 2, z: 3.5 } },
  ],
  pickup: { radius: 1.8, x: -13.1, y: 5.09, z: -36.01 },
  rows: [
    { id: 'gate-lever', kind: 'lever', prompt: { x: -141.77, y: -1.88737, z: 66.891 }, x: -141.77, y: -2.48737, yaw: -1.17, z: 66.891 },
    { id: 'token-1', kind: 'pickup', prompt: null, x: 10, y: 1, yaw: 0, z: 2 },
  ],
  signals: { pond: { radius: 2.8, x: -63.2, y: -0.86, z: 103.5 } },
};

test('HA19 spots: placed spots read as the old spots file, key for key', () => {
  expect(JSON.stringify(questSpotPlaces(SPOTS, TAGS))).toBe(JSON.stringify(FILE));
});

test('HA19 spots: a spot at an undeclared point, or a prompt with no radius, is refused by name', () => {
  expect(() => questSpotPlaces([{ id: 'x', role: 'row', kind: 'lever', place: 'nowhere' }], TAGS)).toThrow(/nowhere/u);
  expect(() => questSpotPlaces([...SPOTS.slice(7), { id: 'board', role: 'board', place: 'token-1' }], TAGS)).toThrow(/radius/u);
});
