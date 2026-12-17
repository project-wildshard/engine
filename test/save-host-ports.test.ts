// HOST-AUDIT HA29 save rules on HA15's host switch: a room saved on a zone before its port still opens after it.
// Camps (HA15): the creature owners change (the roster's continuation goes, the camp's rivals stand), so the exact
// restore is refused as before, and the fresh world carries the save's progress: flags, quest steps, kill credit, quest
// records and filed receipts (HD23: progress kept, scripts restart).
// Retired (lane f114-pins2): the senses half (HA20), a room saved on the old `player/stealth` host restoring whole on the
// senses host with its stealth seats retired. From Nalati r27 no pinned product ships `player/stealth`, so no pin runs the
// old stealth host that makes such a save: no pin reaches "an old-host save restores whole on the senses host".
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decodeSimSnapshot, serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { SaveStore } from '../src/shared/engine/saves/store';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { rowsProduct, traceWorld, zoneProduct } from './fixtures/campPort';
import { loadScaledMs } from './fixtures/loadBudget';

const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const walk = (ticks: number, from = 0): HeadlessCommand[][] => Array.from({ length: ticks }, (_, index): HeadlessCommand[] => {
  const tick = index + from;
  return [{ kind: 'player', moveX: Math.sin(tick / 150), moveZ: -1, yaw: tick / 400, ...tick % 120 === 30 ? { jump: true } : {} }];
});

const room = (input: { product: ShardFolder; assets: Map<string, Uint8Array> }, snapshot?: string): Promise<NativeHeadlessResident> =>
  createNativeHeadlessResident({ shard: input.product.shardfile, assets: input.assets, rapier, product: input.product }, snapshot, { room: true });

test('a room saved before the camps port opens on the camps with its progress', async () => {
  // Pine r25 ships the camps port: the room saved before it is r21's, its rows read back from the camps (`rowsProduct`)
  const SLUG = 'pine-hollow', shipped = await rowsProduct(SLUG);
  const camped = await zoneProduct(SLUG);
  const old = await room(shipped);
  traceWorld(old, walk(120));
  // progress the room made: a step reached, a record kept, a receipt filed
  const quest = old.host.quests.find(row => row.def.steps.length > 1);
  if (quest === undefined) throw new Error('No quest with steps');
  const second = quest.def.steps[1]; if (second === undefined) throw new Error('No second step');
  quest.restore({ version: 1, id: quest.def.id, started: true, currentId: second.id });
  old.host.flags.set('ported.progress');
  old.host.slots.questState['ported.record'] = { kept: 1 };
  old.host.slots.ledgerDedupe.push('ported.receipt');
  traceWorld(old, walk(30, 120));
  const saved = decodeSimSnapshot(serializeSimSnapshot(snapshotSimHostBytes(old.host)));
  old.dispose();
  const input = { shard: camped.product.shardfile, assets: camped.assets, rapier, product: camped.product };
  const options = { saves: new SaveStore({ local: null, session: null }), lone: true, wholeSolids: true, pageless: true };
  await expect(openCellWorld({ instance: SLUG }, input, saved, options), 'the camps change the world').rejects.toThrow();
  const world = await openCellWorld({ instance: SLUG }, input, undefined, options, saved);
  try {
    expect(world.adopt(saved)).toBe(true);
    const { host } = world;
    expect(host.flags.has('ported.progress')).toBe(true);
    for (const flag of saved.flags) expect(host.flags.has(flag), flag).toBe(true);
    expect(host.quests.find(row => row.def.id === quest.def.id)?.snapshot()).toEqual(saved.quests.find(row => row.id === quest.def.id));
    expect(host.slots.questState['ported.record']).toEqual({ kept: 1 });
    expect(host.slots.ledgerDedupe).toContain('ported.receipt');
    // the camps world plays on, and its own save restores exactly
    world.step([]);
    const again = decodeSimSnapshot(serializeSimSnapshot(snapshotSimHostBytes(host)));
    const reopened = await openCellWorld({ instance: SLUG }, input, again, options);
    expect(reopened.host.flags.has('ported.progress')).toBe(true);
    reopened.dispose();
  } finally { world.dispose(); }
}, loadScaledMs(240_000));
