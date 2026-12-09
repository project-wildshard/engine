import { describe, expect, it } from 'vitest';
import { PlaceTagIndex } from './placeTags';
import { WaypointPlaces, worldStamp } from './waypoints';

const SPAWN = { x: 1, y: 2, z: 3, yaw: 0.5 };
const TAGS = new PlaceTagIndex({ tags: [{ id: 'post', meaning: 'a post' }], points: [{ id: 'dock', at: [40, 1, -10], yaw: 1.5, tags: ['post'] }] });
const SECTION = {
  posts: [
    { id: 'start', kind: 'respawn', at: [0, 5, 0], yaw: 0.25, start: true },
    { id: 'ridge', kind: 'checkpoint', at: [100, 8, 50], radius: 6, label: 'place.ridge' },
    { id: 'dock', kind: 'travel', place: 'dock', radius: 4, network: 'boats' },
    { id: 'tower', kind: 'travel', at: [-80, 30, 0], network: 'boats', unlock: { by: 'flag', flag: 'towerLit', scope: 'shared' } },
    { id: 'gate', kind: 'travel', at: [0, 0, 200], network: 'road', unlock: { by: 'open' } },
    { id: 'arena.respawn', kind: 'respawn', at: [9, 9, 9], encounter: 'arena' },
  ],
  save: { place: 'position' },
};

describe('WaypointPlaces (HOST-AUDIT HA29, world/waypoints)', () => {
  it('starts at the start post, else the spawn', () => {
    expect(new WaypointPlaces(SECTION, SPAWN, TAGS).start()).toEqual({ x: 0, y: 5, z: 0, yaw: 0.25 });
    const none = new WaypointPlaces(undefined, SPAWN);
    expect(none.declared).toBe(false);
    expect(none.start()).toEqual(SPAWN);
  });
  it('reads a post on a tagged point through the tag index', () => {
    const book = new WaypointPlaces(SECTION, SPAWN, TAGS);
    expect(book.post('dock')?.pose).toEqual({ x: 40, y: 1, z: -10, yaw: 1.5 });
    expect(() => new WaypointPlaces(SECTION, SPAWN)).toThrow(/world\/tags does not declare/u);
  });
  it('lists checkpoints as respawn places by id, and what a position reaches', () => {
    const book = new WaypointPlaces(SECTION, SPAWN, TAGS);
    expect(book.checkpoints()).toEqual([{ id: 'ridge', label: 'place.ridge', x: 100, z: 50, r: 6 }]);
    expect(book.reachedAt(102, 51)).toEqual(['ridge']);
    expect(book.reachedAt(41, -9)).toEqual(['dock']);
    expect(book.reachedAt(0, 0)).toEqual([]);
    expect(book.encounterRespawn('arena')?.pose.x).toBe(9);
  });
  it('opens travel posts by reach, flag or always, per network', () => {
    const book = new WaypointPlaces(SECTION, SPAWN, TAGS);
    const lit = (name: string): boolean => name === 'towerLit';
    expect(book.travel([], () => false).map(post => post.id)).toEqual(['gate']);
    expect(book.travel(['dock'], lit, 'boats').map(post => post.id)).toEqual(['dock', 'tower']);
    expect(book.travel(['dock'], lit, 'road').map(post => post.id)).toEqual(['gate']);
  });
  it('restores a save by id, renamed, its position only under the same stamp', () => {
    const book = new WaypointPlaces(SECTION, SPAWN, TAGS);
    const steps = [{ from: 1, to: 2, places: [{ from: 'hill', to: 'ridge' }] }];
    const saved = { version: 1, post: 'hill', reached: ['hill', 'gone'], at: [101, 8, 51] as [number, number, number], yaw: 2, stamp: 'wabc' };
    const same = book.restore(saved, { version: 2, steps, stamp: 'wabc' });
    expect(same).toEqual({ version: 2, post: 'ridge', reached: ['ridge'], at: [101, 8, 51], yaw: 2, stamp: 'wabc' });
    expect(book.standOf(same)).toEqual({ x: 101, y: 8, z: 51, yaw: 2 });
    const moved = book.restore(saved, { version: 2, steps, stamp: 'wdef' });
    expect(moved.at).toBeUndefined();
    expect(book.standOf(moved)).toEqual({ x: 100, y: 8, z: 50, yaw: 0 });
    expect(() => book.restore({ ...saved, version: 3 }, { version: 2, steps })).toThrow(/newer/u);
  });
  it('stamps the fixed colliders: movers and toggled panels never move it', () => {
    const base = { terrain: { file: 'a' }, collision: null, colliders: [{ id: 'wall', panel: null, initialActive: true, shapes: [1] }] };
    const stamp = worldStamp(base);
    expect(stamp).toMatch(/^w[0-9a-f]{16}$/u);
    expect(worldStamp({ ...base, colliders: [...base.colliders, { id: 'door', panel: 'door', initialActive: true, shapes: [2] }] })).toBe(stamp);
    expect(worldStamp({ ...base, colliders: [{ id: 'wall', panel: null, initialActive: true, shapes: [2] }] })).not.toBe(stamp);
  });
});
