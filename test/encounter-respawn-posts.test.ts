import { expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { postedEncounters } from '../src/server/game/shard/declaredEncounters';

// HOST-AUDIT HA29 (format 0.110): an encounter may name no `respawn`; its fight retries at the `world/waypoints` respawn
// post naming it, the place the format's `ha29-spawn-posts` repair wrote from that `respawn`.
const FIGHT = { id: 'arena.beast', entity: 'beast', kind: 'boss', panel: null, name: 'Beast', title: 'of the test', retry: 'Again',
  arena: { at: [12, 0, 12], radius: 6 }, intro: 0.1, introShort: 0.1, respawn: { at: [-4, 0.5, -4], yaw: 1 },
  phases: [{ at: 1, name: 'I', caption: 'one', speed: 0, stopDistance: 1.2, turnRate: 6 }] };
const { respawn: _respawn, ...posted } = FIGHT;
const SPAWN = { x: 0, y: 1, z: 0, yaw: 0 };
const POSTS = { posts: [{ id: 'start', kind: 'respawn', at: [0, 1, 0], yaw: 0, start: true },
  { id: 'arena.beast.respawn', kind: 'respawn', at: [-4, 0.5, -4], yaw: 1, encounter: 'arena.beast' }] };
const shard = (encounters: unknown[]): Shardfile => ({ encounters, spawn: SPAWN }) as unknown as Shardfile;

test('HA29: an encounter with no respawn retries at its post, one that names its own keeps it', () => {
  const kept = shard([FIGHT]), sections = new Map<string, unknown>([['world/waypoints', POSTS]]);
  const [own] = postedEncounters(kept, sections);
  expect(own, 'a row that names its own is that row').toBe(kept.encounters[0]);
  const [filled] = postedEncounters(shard([posted]), sections);
  expect(filled?.respawn).toEqual(FIGHT.respawn);
  expect({ ...filled, respawn: undefined }).toEqual({ ...posted, respawn: undefined });
});

test('HA29: an encounter with neither a respawn nor a post is refused by name', () => {
  expect(() => postedEncounters(shard([posted]), new Map())).toThrow('Encounter arena.beast names no respawn and no world/waypoints respawn post names it');
  const other = { posts: [POSTS.posts[0], { ...POSTS.posts[1], id: 'den.respawn', encounter: 'den.boss' }] };
  expect(() => postedEncounters(shard([posted]), new Map([['world/waypoints', other]]))).toThrow('names no respawn');
});
