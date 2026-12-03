// meta QA 12-01 row 11 (found by lane opus-pine-race on staging v0.1.118): Mott, Pine Hollow's trader, sold nothing online.
// E7.7's shop gate opens a buyer's panel at the world's one unnamed prompt, and a quest host such as Pine has none (its
// trader is a speaker with a talk prompt), so every buy there was refused. The gate now takes a quest host's trader.
import { expect, test } from 'vitest';
import { NetClient } from '../src/client/engine/net/client';
import { directLoopback } from '../src/test/engine/netLoopback';
import { DedicatedRoom } from '../src/server/host/dedicated/dedicatedRoom';
import { nativeQuestSeller } from '../src/server/game/quest/nativeComposition';
import { creditNativeInventory, nativeInventories } from '../src/shared/game/inventoryLaw';
import { serverInput } from './fixtures/dedicated/roomBench';

test('a Pine player buys from Mott at his counter, and not from across the hamlet', { timeout: 120_000 }, async () => {
  const input = await serverInput('pine-hollow');
  const room = await DedicatedRoom.boot({ slug: 'pine-hollow', build: '', bootId: 'pine-shop', input, now: () => 0, post: row => { if (row.kind === 'refused') throw new Error(row.reason); } });
  const link = directLoopback(), client = new NetClient(link.client);
  room.seat({ device: 'a', name: 'a', body: 'p.a', seq: 0, doc: null }, link.server, () => { client.hello('', { player: 'a', name: 'a' }); link.pump(); });
  link.pump(); room.tick();
  const body = room.bodyOf('a'), seller = nativeQuestSeller(room.host);
  if (body === undefined) throw new Error('No body');
  expect(seller, 'a quest host\'s trader is its seller').toBeDefined();
  if (seller === undefined) return;
  const resin = (): number => Object.values(nativeInventories(room.host)).reduce((sum, pack) => sum + (pack['amber-resin'] ?? 0), 0);
  expect(creditNativeInventory(room.host, 'pack', { item: 'amber-resin', count: 6 })).toBe(true);
  const pitch = 1; // the stall's second good: ten pitch-tipped bolts for three amber resin
  const buy = (): void => { client.act({ kind: 'buy', seq: 0, good: pitch }); link.pump(); for (let i = 0; i < 6; i++) { room.tick(); link.pump(); } };
  const stand = (x: number, z: number): void => { body.resetPose({ x, y: room.host.groundHeightAt(x, z) + 0.1, z }, 0); for (let i = 0; i < 4; i++) { room.tick(); link.pump(); } };
  stand(seller.position.x + 40, seller.position.z);
  buy();
  expect(resin(), 'no buy from across the hamlet').toBe(6);
  stand(seller.position.x, seller.position.z);
  buy();
  expect(resin(), 'three resin for ten pitch bolts at the counter').toBe(3);
});
