// HOST-AUDIT HA29 save rules on HA15 and HA20's host switches: a room saved on a zone before its port still opens after it.
// Senses (HA20): the old stealth host's seats are the one continuation the switch leaves without an owner, so they retire
// and the room comes back whole: the same bodies and the same blows on the same ticks as the old room restored on the old
// shard. Camps (HA15): the creature owners change (the roster's continuation goes, the camp's rivals stand), so the exact
// restore is refused as before, and the fresh world carries the save's progress: flags, quest steps, kill credit, quest
// records and filed receipts (HD23: progress kept, scripts restart).
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { decodeSimSnapshot, serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { SaveStore } from '../src/shared/engine/saves/store';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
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

/** The grasslands with or without its shipped `actors/senses` (Nalati r19 ships the port): `senses` false takes the
 *  section out, which is the room before the port (the old stealth host stands on the `player/stealth` rows); true keeps
 *  it, and the old rows may stay or go. */
async function sensesProduct(slug: string, senses: boolean, keepStealth = true): Promise<{ product: ShardFolder; assets: Map<string, Uint8Array> }> {
  const { product: loaded, assets } = await zoneProduct(slug), name = 'actors/senses';
  const sections = outputDescriptor(loaded.shardfile)?.sections as Map<string, unknown> | undefined;
  if (sections === undefined) throw new Error('Missing output');
  if (!loaded.has(name)) throw new Error(`${slug} ships no actors/senses`);
  if (!senses) sections.delete(name);
  const product: ShardFolder = { ...loaded, has: row => row === name ? senses : (keepStealth || row !== 'player/stealth') && loaded.has(row) };
  return { product, assets };
}
/** Every 60 ticks the lead strikes the nearest living body, so the trace holds blows and deaths. */
function blows(live: NativeHeadlessResident): void {
  const { host } = live, lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  host.onStep('test.blows', () => {
    if (host.state.tick % 60 !== 0) return;
    let near: { body: ReturnType<typeof host.entities.get>; d: number } | undefined;
    for (const body of host.entities.values()) {
      const d = body.position.distanceTo(lead.position);
      if (body.alive && (near === undefined || d < near.d)) near = { body, d };
    }
    const body = near?.body; if (body === undefined) return;
    host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: body.maxHp * 0.3, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
  });
}
const room = (input: { product: ShardFolder; assets: Map<string, Uint8Array> }, snapshot?: string): Promise<NativeHeadlessResident> =>
  createNativeHeadlessResident({ shard: input.product.shardfile, assets: input.assets, rapier, product: input.product }, snapshot, { room: true });

test.each([true, false])('a room saved before the senses port restores whole on it (player/stealth kept: %s)', async keepStealth => {
  // Nalati r19 ships the senses port: the room saved before it is the product without its `actors/senses`
  const SLUG = 'nalati-grasslands', shipped = await sensesProduct(SLUG, false);
  const old = await room(shipped);
  traceWorld(old, walk(240));
  const saved = snapshotSimHostBytes(old.host), wire = serializeSimSnapshot(saved);
  old.dispose();
  const stealth = saved.adapters.filter(entry => entry.id.endsWith('stealth.crouch')).map(entry => entry.id);
  expect(stealth, 'the old host saved its seats').toHaveLength(1);
  const before = await room(shipped, wire), after = await room(await sensesProduct(SLUG, true, keepStealth), wire);
  try {
    expect(after.host.retiredAdapters.has(stealth[0] ?? ''), 'the stealth seats retire').toBe(true);
    expect(after.host.state.tick).toBe(before.host.state.tick);
    for (const live of [before, after]) blows(live);
    const tape = walk(600, 240), a = traceWorld(before, tape), b = traceWorld(after, tape);
    expect(a.events.length, 'the walk lands blows').toBeGreaterThan(0);
    expect(b.events).toEqual(a.events);
    expect(b.bodies).toEqual(a.bodies);
    // and the next save is the senses world's own, without the old seats
    expect(snapshotSimHostBytes(after.host).adapters.some(entry => entry.id === stealth[0])).toBe(false);
  } finally { before.dispose(); after.dispose(); }
}, loadScaledMs(240_000));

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
