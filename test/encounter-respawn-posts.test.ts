import { expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { postedEncounters } from '../src/server/game/shard/declaredEncounters';

// HOST-AUDIT HA29 (the D step): every encounter retries at the `world/waypoints` respawn post naming it. A row's own
// `respawn` (`combat.encounter-respawn`, refused at format 0.113, whose chain lifts it into a post) is no longer read.
const FIGHT = { id: 'arena.beast', entity: 'beast', kind: 'boss', panel: null, name: 'Beast', title: 'of the test', retry: 'Again',
  arena: { at: [12, 0, 12], radius: 6 }, intro: 0.1, introShort: 0.1,
  phases: [{ at: 1, name: 'I', caption: 'one', speed: 0, stopDistance: 1.2, turnRate: 6 }] };
const SPAWN = { x: 0, y: 1, z: 0, yaw: 0 };
const POSTS = { posts: [{ id: 'start', kind: 'respawn', at: [0, 1, 0], yaw: 0, start: true },
  { id: 'arena.beast.respawn', kind: 'respawn', at: [-4, 0.5, -4], yaw: 1, encounter: 'arena.beast' }] };
const shard = (encounters: unknown[]): Shardfile => ({ encounters, spawn: SPAWN }) as unknown as Shardfile;

test('HA29: an encounter retries at its post, and a row\'s own respawn is not read', () => {
  const sections = new Map<string, unknown>([['world/waypoints', POSTS]]);
  const [filled] = postedEncounters(shard([FIGHT]), sections);
  expect(filled?.respawn).toEqual({ at: [-4, 0.5, -4], yaw: 1 });
  expect({ ...filled, respawn: undefined }).toEqual({ ...FIGHT, respawn: undefined });
  const [old] = postedEncounters(shard([{ ...FIGHT, respawn: { at: [30, 0, 30], yaw: 2 } }]), sections);
  expect(old?.respawn, 'the post, not the old field').toEqual({ at: [-4, 0.5, -4], yaw: 1 });
});

test('HA29: an encounter no post names is refused by name, even one that names its own respawn', () => {
  expect(() => postedEncounters(shard([FIGHT]), new Map())).toThrow('Encounter arena.beast: no world/waypoints respawn post names it');
  expect(() => postedEncounters(shard([{ ...FIGHT, respawn: { at: [0, 0, 0], yaw: 0 } }]), new Map())).toThrow('no world/waypoints respawn post names it');
  const other = { posts: [POSTS.posts[0], { ...POSTS.posts[1], id: 'den.respawn', encounter: 'den.boss' }] };
  expect(() => postedEncounters(shard([FIGHT]), new Map([['world/waypoints', other]]))).toThrow('no world/waypoints respawn post names it');
});
