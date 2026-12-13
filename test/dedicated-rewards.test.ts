import { expect, test } from 'vitest';
// oxlint-disable-next-line import/no-nodejs-modules -- Exercise release admission with a real ephemeral signature.
import { generateKeyPairSync, sign } from 'node:crypto';
import { NetClient } from '../src/client/engine/net/client';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { directLoopback } from '../src/test/engine/netLoopback';
import { DedicatedRoom } from '../src/server/host/dedicated/dedicatedRoom';
import { parseDoc } from '../src/server/host/dedicated/playerDoc';
import { validPlayerStore } from '../src/server/host/dedicated/playerStore';
import type { SaveWrite } from '../src/server/host/dedicated/saves/saveStore';
import { serverInput } from './fixtures/dedicated/roomBench';
import { readReleaseFile } from '../src/server/host/dedicated/releaseFile';
import { Vector3 } from 'three';
import { declareOrdinaryGhosts, ordinaryGhost } from './fixtures/forest-ordinary-ghosts';
import { mountedPlayerOf } from '../src/server/game/riding/native';
import { exportPlayer, importPlayer } from '../src/server/host/dedicated/playerDoc';

test('E7 refuses a pre-flip save epoch', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const body = JSON.stringify({ channel: 'production', serial: 1, engineBuild: 'e7', saveEpoch: 0, shards: [] });
  const signed = JSON.stringify({ body, signature: sign(null, Buffer.from(body), privateKey).toString('hex') });
  expect(() => readReleaseFile(signed, publicKey.export({ type: 'spki', format: 'der' }).toString('hex'))).toThrow();
});

test('reward documents are admitted only with valid reward data', () => {
  const documentName = 'wildshard.save.v2.pine-hollow';
  expect(validPlayerStore({ [documentName]: JSON.stringify({ keys: { 'creature-rewards': { v: 1, data: { legacyOwner: null, players: {} } } } }) }, 'pine-hollow')).toBe(true);
  expect(validPlayerStore({ [documentName]: JSON.stringify({ keys: { 'creature-rewards': { v: 1, data: { players: 'bad' } } } }) }, 'pine-hollow')).toBe(false);
});

test('reward profiles checkpoint, restart on another seat, and release both identities', async () => {
  const input = await serverInput('pine-hollow'), writes: SaveWrite[] = [];
  declareOrdinaryGhosts(input.shard);
  const boot = (): Promise<DedicatedRoom> => DedicatedRoom.boot({ slug: 'pine-hollow', build: '', bootId: 'rewards', input, now: () => 0, post: row => { if (row.kind === 'save') writes.push(row.write); if (row.kind === 'refused') throw new Error(row.reason); } });
  const enter = (room: DedicatedRoom, device: string, saved?: SaveWrite): ReturnType<typeof directLoopback> => {
    const link = directLoopback(), client = new NetClient(link.client);
    room.seat({ device, name: device, body: `p.${device}`, seq: saved?.seq ?? 0, doc: saved === undefined ? null : parseDoc(saved.doc, saved.saveVersion, 'pine-hollow') }, link.server, () => { client.hello('', { player: device, name: device }); link.pump(); });
    link.pump(); return link;
  };
  const room = await boot();
  let fresh: DedicatedRoom | undefined;
  try {
    const first = enter(room, 'a'), read = shardRows(room.host).owned.get('creature-rewards');
    expect(read).toBeTypeOf('function'); read?.('actor.player', new Map());
    const goods = room.cell.owned.of('actor.player');
    goods.file({ grant: 'item', name: 'ghost-stag', amount: 1 });
    expect(goods.count('ghost-stag'), 'a finish is reward state, never inventory').toBe(0);
    const deer = ordinaryGhost(room.host), player = room.bodyOf('a');
    if (player === undefined) throw new Error('No player');
    expect(room.host.combat.hit({ source: player.health, sourceTags: ['actor.player', 'cover.checked'], target: deer.combatActor(), amount: deer.maxHp * 10, point: deer.position.clone(), dir: new Vector3(0, 0, 1) })?.killed).toBe(true);
    room.tick(); room.tick();
    player.resetPose(deer.position, 0);
    actRoutes(room.host).claims.get('finish.claim.ghost-stag')?.(player.id);
    const earned = new Map<string, number>(); read?.(player.id, earned);
    expect(earned.get('finish.ghost-stag')).toBe(1); expect(earned.get('journal.ghost-stag.taken')).toBe(2);
    first.server.close('left');
    expect(actRoutes(room.host).identities.has('actor.player')).toBe(false);
    const saved = writes.at(-1); expect(saved).toBeDefined();
    expect(JSON.stringify(parseDoc(saved?.doc, saved?.saveVersion ?? 0)?.store)).toContain('creature-rewards');
    expect(parseDoc(saved?.doc, saved?.saveVersion ?? 0, 'pine-hollow')).not.toBeNull();
    fresh = await boot(); enter(fresh, 'other'); const back = enter(fresh, 'a', saved);
    expect(fresh.bodyOf('a')?.id).toBe('p.a');
    const restored = new Map<string, number>();
    shardRows(fresh.host).owned.get('creature-rewards')?.('p.a', restored);
    expect(restored).toEqual(earned);
    back.server.close('left');
    expect(actRoutes(fresh.host).identities.has('p.a')).toBe(false);
    const last = writes.at(-1);
    expect(parseDoc(last?.doc, last?.saveVersion ?? 0)?.store).toEqual(parseDoc(saved?.doc, saved?.saveVersion ?? 0)?.store);
  } finally { fresh?.dispose(); room.dispose(); }
});

// Nalati r19 rides on the declared mount (HOST-AUDIT HA17), whose saddle reads the rider's own bag: the rider is a seated
// player, as every rider in a room is.
test('a checkpoint leaves a live rider mounted and restores on foot', async () => {
  const input = await serverInput('nalati-grasslands');
  const boot = (): Promise<DedicatedRoom> => DedicatedRoom.boot({ slug: 'nalati-grasslands', build: '', bootId: 'rider', input, now: () => 0, post: () => undefined });
  const enter = (room: DedicatedRoom, device: string): void => {
    const link = directLoopback(), client = new NetClient(link.client);
    room.seat({ device, name: device, body: `p.${device}`, seq: 0, doc: null }, link.server, () => { client.hello('', { player: device, name: device }); link.pump(); });
    link.pump();
  };
  const room = await boot(), fresh = await boot();
  try {
    enter(room, 'a'); enter(fresh, 'a');
    const player = room.bodyOf('a'), back = fresh.bodyOf('a'), mounted = player === undefined ? undefined : mountedPlayerOf(room.host, player.id), horse = mounted?.mountables[0];
    if (mounted === undefined || player === undefined || back === undefined || horse === undefined) throw new Error('No mounted player');
    expect(mounted.mount(horse.entityId)).toBe(true);
    const before = player.position.clone(), saved = exportPlayer(room.host, player, { store: {}, ledger: { serial: 0, rows: [] } });
    expect(saved.at).toMatchObject({ x: mounted.body.feet.x, y: mounted.body.feet.y, z: mounted.body.feet.z });
    expect(mounted.mounted).toBe(true); expect(mounted.horse).toBe(horse);
    expect(player.modes.current()).toBe('ride'); expect(player.position.distanceTo(before)).toBe(0);
    importPlayer(fresh.host, back, saved);
    expect(back.modes.current()).toBe('foot'); expect(mountedPlayerOf(fresh.host, back.id)?.mounted).toBe(false);
  } finally { fresh.dispose(); room.dispose(); }
});

// v0.1.128 staging: a returning player's doc remembered a Nalati creature in their weapon seat (a blade contact, a lance's
// history, an arrow stuck in it) that the cutover's content no longer spawns; the join threw "Missing native weapon target"
// 19 times and the page said "Server updating" for good. A body the doc's old world held and this one doesn't is gone with it.
test('a doc whose weapon remembers a body this world never had still joins, and saves again', async () => {
  const input = await serverInput('nalati-grasslands');
  const boot = (): Promise<DedicatedRoom> => DedicatedRoom.boot({ slug: 'nalati-grasslands', build: '', bootId: 'gone', input, now: () => 0, post: () => undefined });
  const room = await boot(), fresh = await boot();
  try {
    const player = room.host.players.get('actor.player'), back = fresh.host.players.get('actor.player');
    if (player === undefined || back === undefined) throw new Error('No player');
    const saved = exportPlayer(room.host, player, { store: {}, ledger: { serial: 0, rows: [] } }), gone = 'creature:99999';
    const index = saved.seats.findIndex(seat => typeof seat === 'string' && seat.includes('"blade"'));
    const held = saved.seats[index];
    if (typeof held !== 'string') throw new Error('No native weapon seat');
    const seat = JSON.parse(held) as { blade: { struck: string[] }; polearm: { rehit: [string, number][]; previous: [string, { x: number; y: number; z: number }][] };
      stopped: { stuck: Record<string, unknown>[] } };
    seat.blade.struck = [gone];
    seat.polearm.rehit = [[gone, 0]]; seat.polearm.previous = [[gone, { x: 0, y: 0, z: 0 }]];
    seat.stopped.stuck = [{ position: [0, 0, 0], direction: [0, 0, 1], body: gone, local: [0, 0, 0], localDirection: [0, 0, 1], recoverable: true }];
    const seats = [...saved.seats]; seats[index] = JSON.stringify(seat);
    expect(() => { importPlayer(fresh.host, back, { ...saved, seats }); }).not.toThrow();
    const again = exportPlayer(fresh.host, back, { store: {}, ledger: { serial: 0, rows: [] } }).seats[index];
    expect(typeof again === 'string' && again.includes('"stuck":[]')).toBe(true);
  } finally { fresh.dispose(); room.dispose(); }
});
