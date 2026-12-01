import {expect, test} from 'vitest';
import {copyArgs, IMMUTABLE, indexKey, restampable, restampPlan} from '../src/scripts/cooked-restamp.mjs';

const sha = 'a'.repeat(64);

test('CK1: only keys whose bytes never change are re-stamped', () => {
  expect(restampable(`shards/pine-hollow/0.0.18/common/${sha}.jpg`)).toBe(true);
  expect(restampable(`shards/pine-hollow/0.0.18/cooks/1.21.0/${sha}/index.json`), 'a newer validator replaces it (v0.1.108)').toBe(false);
  expect(restampable('shards/pine-hollow/0.0.18/cooks/1.21.0/assets/spawn/manifest.json')).toBe(false);
  expect(restampable('assets/pine-hollow/baked/tex/clouds.jpg')).toBe(false);
  expect(restampable('clear-cache.json')).toBe(false);
});

test('CK1: the self-copy keeps type, encoding and the sha256 metadata', () => {
  const args = copyArgs('b', 'k', {ContentType: 'application/octet-stream', ContentEncoding: 'br', Metadata: {sha256: sha}});
  expect(args).toEqual(expect.arrayContaining(['--metadata-directive', 'REPLACE', '--cache-control', IMMUTABLE, '--content-encoding', 'br',
    '--metadata', JSON.stringify({sha256: sha}), '--content-type', 'application/octet-stream', '--copy-source', 'b/k']));
  expect(copyArgs('b', 'k', {})).not.toContain('--content-encoding');
});

test('FER16: --indexes re-stamps only the versioned indexes, with the cook\'s minute-long header', () => {
  const index = `shards/pine-hollow/0.0.18/cooks/1.21.0/${sha}/index.json`, content = `shards/pine-hollow/common/${sha}.jpg`;
  const keys = [index, content, 'shards/pine-hollow/0.0.18/cooks/1.21.0/assets/spawn/manifest.json', 'clear-cache.json'];
  expect(restampPlan(keys, true)).toEqual({keys: [index], cache: 'public, max-age=60'});
  expect(restampPlan(keys, false)).toEqual({keys: [content], cache: IMMUTABLE});
  expect(indexKey(index)).toBe(true);
  expect(indexKey(content)).toBe(false);
  expect(copyArgs('b', index, {ContentType: 'application/json', ETag: '"e1"'}, 'public, max-age=60'))
    .toEqual(expect.arrayContaining(['--cache-control', 'public, max-age=60', '--copy-source-if-match', '"e1"']));
  expect(copyArgs('b', index, {})).not.toContain('--copy-source-if-match');
});
