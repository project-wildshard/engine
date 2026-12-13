import { expect, test } from 'vitest';
import { arenaEntryBrain } from '../src/server/game/boss/arenaRoomEntry';

// HOST-AUDIT HA18 (ship-146): the King's room runs only as its brain encounter. A room entry whose `combat/encounters`
// row carries no brain or no floor has no fight left to run, so it is refused by the encounter's name, not played.
type Product = Parameters<typeof arenaEntryBrain>[0];
const input = { room: {}, encounter: { definition: { id: 'golden-king' }, page: {}, portal: {}, program: {} } };
const product = (encounter: object): Product => ({
  shardfile: { encounters: [{ id: 'golden-king', ...encounter }] }, has: () => false, section: () => [],
}) as unknown as Product;

test('HA18: a room entry whose encounter row has no brain is refused by name', () => {
  expect(() => arenaEntryBrain(product({}), input)).toThrow(/golden-king.*brain/u);
  expect(() => arenaEntryBrain(product({ floor: {} }), input), 'a floor alone runs nothing').toThrow(/golden-king.*brain/u);
});
