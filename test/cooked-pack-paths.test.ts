import { expect, test } from 'vitest';
import { COOKED_ORIGIN, cookedContentKey, cookedIndexKey, cookedKeyOwned, cookedObjectKey, cookedShardPrefix, cookedVersionPrefix, readCookedIndexAddress, roomPackOrigin } from '../src/shared/game/shardfile/cookedPackPaths';

const ref = { slug: 'driftwood-isle', shardVersion: '0.2.13', cookVersion: '1.0.0', cookHash: 'a'.repeat(64) };

test('a cooked index is addressed by the raw shard version and cook identity', () => {
  expect(new URL(cookedIndexKey(ref), COOKED_ORIGIN).href).toBe(
    `https://cooked.wildshard.io/shards/driftwood-isle/0.2.13/cooks/1.0.0/${ref.cookHash}/index.json`,
  );
  expect(cookedIndexKey({ ...ref, shardVersion: '0.2.13-candidate.1' })).toContain('/0.2.13-candidate.1/');
  expect(() => cookedIndexKey({ ...ref, shardVersion: '0.2.13-candidate.01' })).toThrow('Invalid cooked shard identity');
  expect(() => cookedIndexKey({ ...ref, shardVersion: '13' })).toThrow('Invalid cooked shard identity');
  expect(() => cookedIndexKey({ ...ref, cookHash: '../preview' })).toThrow('Invalid cook hash');
});

test('paths resolve only to objects in the named shard version and cook', () => {
  const image = `${cookedShardPrefix(ref)}common/${'b'.repeat(64)}.png`;
  const map = `${cookedVersionPrefix(ref)}shardfiles/driftwood-isle/map.png`;
  const objects = { 'assets/driftwood-isle/image.png': image, 'shardfiles/driftwood-isle/map.png': map };
  expect(cookedObjectKey(ref, objects, '/assets/driftwood-isle/image.png?v=1234')).toBe(image);
  expect(cookedObjectKey(ref, objects, '/shardfiles/driftwood-isle/map.png')).toBe(map);
  expect(cookedObjectKey(ref, objects, '/absent')).toBeUndefined();
  expect(() => cookedObjectKey({ ...ref, cookVersion: '2.0.0' }, objects, 'shardfiles/driftwood-isle/map.png')).toThrow('outside its shard version');
});

test('CK4: an index reads its zone store (CK2) and the old per-version keys, never another zone', () => {
  const sha = 'd'.repeat(64), zone = cookedContentKey(ref.slug, sha, '.pack.br');
  expect(zone).toBe(`shards/driftwood-isle/common/${sha}.pack.br`);
  expect(cookedContentKey(ref.slug, sha, '')).toBe(`shards/driftwood-isle/common/${sha}`);
  const old = `${cookedShardPrefix(ref)}common/${'b'.repeat(64)}.png`, cooked = `${cookedVersionPrefix(ref)}assets/spawn/manifest.json`;
  const objects = {'assets/spawn/parts/a.pack.br': zone, 'assets/driftwood-isle/image.png': old, 'assets/spawn/manifest.json': cooked};
  expect(cookedObjectKey(ref, objects, '/assets/spawn/parts/a.pack.br')).toBe(zone);
  expect(cookedObjectKey(ref, objects, '/assets/driftwood-isle/image.png')).toBe(old);
  expect(cookedObjectKey(ref, objects, '/assets/spawn/manifest.json')).toBe(cooked);
  // A new shard version and cook version of the zone still own its store.
  expect(cookedKeyOwned({...ref, shardVersion: '0.3.0', cookVersion: '2.0.0'}, zone)).toBe(true);
  expect(cookedKeyOwned(ref, `shards/pine-hollow/common/${sha}.pack.br`)).toBe(false);
  expect(cookedKeyOwned(ref, 'shards/driftwood-isle/common/clouds.jpg')).toBe(false);
  expect(cookedKeyOwned(ref, `shards/driftwood-isle/common/nested/${sha}.png`)).toBe(false);
  expect(cookedKeyOwned(ref, `common/${sha}.png`)).toBe(false);
  expect(() => cookedObjectKey(ref, {x: `shards/pine-hollow/common/${sha}.png`}, 'x')).toThrow('outside its shard version');
  expect(() => cookedContentKey(ref.slug, 'nothex', '.png')).toThrow('Invalid cooked content name');
  expect(() => cookedContentKey('../x', sha, '.png')).toThrow('Invalid cooked shard identity');
  expect(readCookedIndexAddress({...ref, hash: 'c'.repeat(64), objects}).objects).toEqual(objects);
});

test('the index address and mount both resolve the same version-owned object', () => {
  const path = 'assets/driftwood-isle/image.png';
  const key = `${cookedShardPrefix(ref)}common/${'b'.repeat(64)}.png`;
  const address = {...ref, hash: 'c'.repeat(64), objects: {[path]: key}, mounts: {[`/${path}`]: key}};
  expect(readCookedIndexAddress(address)).toEqual(address);
  expect(() => readCookedIndexAddress({...address, mounts: {[`/${path}`]: 'wrong'}})).toThrow('Invalid cook mount');
});

// v0.1.106 crash-looped staging: RP5 rooms read only PACK_ORIGIN, and the box's still named the retired packs bucket
test('a room whose PACK_ORIGIN still names the retired packs bucket reads the cooked store; a rig keeps its own', () => {
  expect(roomPackOrigin('https://packs.wildshard.io')).toBe(COOKED_ORIGIN);
  expect(roomPackOrigin('https://packs.wildshard.io/')).toBe(COOKED_ORIGIN);
  expect(roomPackOrigin('https://wildshard-packs.wildshard.workers.dev')).toBe(COOKED_ORIGIN);
  expect(roomPackOrigin('https://cooked.wildshard.io')).toBe('https://cooked.wildshard.io');
  expect(roomPackOrigin('file:///tmp/rig/')).toBe('file:///tmp/rig/');
});
