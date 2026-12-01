import {expect, test} from 'vitest';
import {copyArgs, IMMUTABLE, restampable} from '../src/scripts/cooked-restamp.mjs';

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
