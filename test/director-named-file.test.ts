// HOST-AUDIT HA22: a row names its director file (`directors/<id>.json`, format 0.110); one naming none, or `true`,
// reads `directors/main.json` as before. The reader opens the named file and nothing else.
import { expect, test } from 'vitest';
import { DEFAULT_DIRECTOR_FILE, namedDirectorFile, readDirectorDocument } from '../src/shared/game/shard/director';
import { SHARD, shippedInput } from './fixtures/dedicatedDoc';

const FRESH = 'directors/finale.json';

test('a row names its director file; none or true is the default', () => {
  expect(namedDirectorFile(undefined)).toBe(DEFAULT_DIRECTOR_FILE);
  expect(namedDirectorFile(true)).toBe(DEFAULT_DIRECTOR_FILE);
  expect(namedDirectorFile(FRESH)).toBe(FRESH);
  for (const bad of [false, 'finale', 'scenes/finale.json', 'directors/a/b.json', 'directors/.json', 3])
    expect(() => namedDirectorFile(bad)).toThrow('Invalid director file');
});

test('the reader opens the named director, the same document as under the default name', { timeout: 60_000 }, async () => {
  const product = (await shippedInput(SHARD)).product;
  if (product === undefined) throw new Error('No shipped product');
  const bytes = await product.file(DEFAULT_DIRECTOR_FILE), opened: string[] = [];
  const moved = { file: (name: string): Promise<Uint8Array> => {
    opened.push(name);
    if (name === DEFAULT_DIRECTOR_FILE) throw new Error('the default director was opened');
    return name === FRESH ? Promise.resolve(bytes) : product.file(name);
  } };
  const kept = await readDirectorDocument(product), named = await readDirectorDocument(moved, undefined, FRESH);
  expect(opened[0]).toBe(FRESH);
  expect(named.bytes).toEqual(kept.bytes);
  expect(named.stages).toEqual(kept.stages);
  expect(named.create().snapshot()).toBe(kept.create().snapshot());
});
