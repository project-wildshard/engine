import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { jobSlots, verdictAdmits } from '../src/cook/game/cookWorker';
import { readVersionedCook, writeVersionedCook } from '../src/cook/game/publishCooked';
import { admittedRevisions } from '../src/shared/game/shardfile/cookedPackPaths';
import { indexKeys, indexReader, lastSeconds, missingCooks, poolSlots, PREFILL_COMMAND, prefillHeads, prefillRefusal, productionOnlyHeads } from '../src/scripts/cook-prefill.mjs';

// Meta QA 11-26 row 92: v0.1.103's train held at local QA because no pinned zone had an index at the moved cook hash.
const hash = (c: string) => c.repeat(64);
const recipe = { cookVersion: '1.21.0', cookHash: hash('a'), sameOutputFrom: hash('b') };
const pins = [
  { slug: 'brasscap-mesa', shardVersion: '0.5.21', hash: hash('1') },
  { slug: 'glowfen', shardVersion: '0.3.6', hash: hash('2') },
];
const keys = { R2_ACCOUNT_ID: 'acct', R2_COOKED_ACCESS_KEY_ID: 'id', R2_COOKED_SECRET_ACCESS_KEY: 'secret' };

describe('cook prefill', () => {
  test('each pin needs its index at the tree\'s cook', () => {
    expect(indexKeys(pins, recipe).map(row => row.key)).toEqual([
      `shards/brasscap-mesa/0.5.21/cooks/1.21.0/${hash('a')}/index.json`,
      `shards/glowfen/0.3.6/cooks/1.21.0/${hash('a')}/index.json`,
    ]);
  });

  test('a 404 index is missing, a 200 under this validator is held, anything else refuses', async () => {
    const held = new Set([indexKeys(pins, recipe)[1]?.key]);
    const read = async (key: string) => held.has(key) ? { status: 200, revision: 'v2' } : { status: 404 };
    expect((await missingCooks(pins, recipe, read, 'v2')).map(pin => pin.slug)).toEqual(['brasscap-mesa']);
    expect(await missingCooks(pins, recipe, async () => ({ status: 200, revision: 'v2' }), 'v2')).toEqual([]);
    await expect(missingCooks(pins, recipe, async () => ({ status: 503 }), 'v2')).rejects.toThrow(/answered 503/u);
  });

  // QA 11-26 row 93: v0.1.103's carried indexes named the old validator, so its page refused every zone.
  test('an index whose verdict another validator made is missing', async () => {
    const stale = async () => ({ status: 200, revision: 'v1' }), none = async () => ({ status: 200 });
    expect((await missingCooks(pins, recipe, stale, 'v2')).map(pin => pin.slug)).toEqual(['brasscap-mesa', 'glowfen']);
    expect(await missingCooks(pins, recipe, none, 'v2')).toHaveLength(2);
  });

  test('missing indexes without the cook keys refuse and name the command', () => {
    expect(prefillRefusal([], recipe, {})).toBeUndefined();
    expect(prefillRefusal(pins, recipe, keys)).toBeUndefined();
    const refusal = prefillRefusal(pins.slice(0, 1), recipe, { R2_ACCOUNT_ID: 'acct' });
    expect(refusal).toContain('1 zone(s) have no index at cook 1.21.0 aaaaaaaaaaaa (brasscap-mesa)');
    expect(refusal).toContain('R2_COOKED_ACCESS_KEY_ID, R2_COOKED_SECRET_ACCESS_KEY are unset');
    expect(refusal).toContain(PREFILL_COMMAND);
  });
});

// v0.1.119 held at production go-live (FR-A17): the open-plots re-seed left two production heads no pin named, the prefill never
// carried them to cook c34ecd3e, and the box's own carry proof refused them. The prefill now carries every production head.
describe('production heads no pin names', () => {
  const thinIce = { slug: 'open-plot-thin-ice', hash: hash('6'), shardVersion: '0.0.2', uploadNumber: 3 };
  test('join the pins, once each; a pinned head or one without a shard version does not', async () => {
    const live = [{ ...pins[0]!, uploadNumber: 9 }, thinIce, { ...thinIce }, { slug: 'unversioned', hash: hash('7') }];
    expect(productionOnlyHeads(pins, live)).toEqual([thinIce]);
    await expect(missingCooks([...pins, ...productionOnlyHeads(pins, live)], recipe, async () => ({ status: 404 }), 'v2')).resolves.toHaveLength(3);
  });

  test('are cooked as the live head that names them', () => {
    const extra = productionOnlyHeads(pins, [thinIce]);
    expect(prefillHeads(extra, [[thinIce], [], []])).toEqual({ copies: [[thinIce], [], []], orphans: [] });
  });

  test('the prefill reads production before it counts what is missing', () => {
    const prefill = readFileSync(join(import.meta.dirname, '../src/scripts/cook-prefill.mjs'), 'utf8');
    expect(prefill).toMatch(/const shards = \[\.\.\.pins, \.\.\.production\];\n {2}let missing = await missingCooks\(shards,/u);
  });
});

// v0.1.106 held in the prefill: production's placement flip in v0.1.105 moved mossgate to upload 29 on every stage, while
// engine's pin stayed at upload 27, so no head was the pin and the prefill refused instead of cooking it.
describe('a pin no stage heads', () => {
  const pin = { slug: 'mossgate', uploadNumber: 27, shardVersion: '0.1.23', hash: hash('3') };
  const flipped = { slug: 'mossgate', uploadNumber: 29, shardVersion: '0.1.25', hash: hash('4') };
  const glowfen = { ...pins[1]!, uploadNumber: 8 };

  test('is cooked from the pin itself, beside the pins a stage heads', () => {
    const { copies, orphans } = prefillHeads([pin, glowfen], [[flipped, glowfen], [flipped], [flipped, glowfen]]);
    expect(orphans).toEqual([pin]);
    expect(copies).toEqual([[glowfen], [], [glowfen, pin]]);
  });

  test('a head that is the pin is cooked as that head, never twice', () => {
    const head = { ...pin, expected: { chainId: 'identity', digest: hash('5') } };
    const { copies, orphans } = prefillHeads([pin], [[flipped], [head], []]);
    expect(orphans).toEqual([]);
    expect(copies).toEqual([[], [head], []]);
  });

  test('a head with the pin\'s hash but another shard version does not hold it', () => {
    const { orphans } = prefillHeads([pin], [[{ ...pin, shardVersion: '0.1.22' }], [], []]);
    expect(orphans).toEqual([pin]);
  });

  test('the prefill no longer refuses an unheaded pin, and its sweep keeps the orphan\'s index', () => {
    const prefill = readFileSync(join(import.meta.dirname, '../src/scripts/cook-prefill.mjs'), 'utf8');
    expect(prefill).not.toMatch(/throw new Error\(`No live, staging or preview head/u);
    expect(prefill).toMatch(/heads: \[\.\.\.heads\.flat\(\), \.\.\.orphans\]/u);
  });
});

// QA 11-26 row 93: a same-output carry keeps a donor's verdict only when the worker's validator made it.
describe('the versioned carry judges the verdict', () => {
  test('an index carries only under the validator that made its verdict', () => {
    const verdict = (revision: string) => ({ verdict: { revision } }) as unknown as Parameters<typeof verdictAdmits>[0];
    expect(verdictAdmits(verdict('4076dcca'), '4076dcca')).toBe(true);
    expect(verdictAdmits(verdict('4f8ad4ee'), '4076dcca')).toBe(false);
    expect(verdictAdmits({}, '4076dcca')).toBe(false);
    expect(verdictAdmits(verdict('4f8ad4ee'), undefined)).toBe(true);
    // FER14: a later validator's row admits as well as the first.
    const both = { verdict: { revision: '4f8ad4ee' }, verdicts: { '4076dcca': { revision: '4076dcca' } } } as unknown as Parameters<typeof verdictAdmits>[0];
    expect(verdictAdmits(both, '4076dcca')).toBe(true);
    expect(verdictAdmits(both, '4f8ad4ee')).toBe(true);
    expect(verdictAdmits(both, 'other')).toBe(false);
  });

  test('both the held index and the donor go through it', () => {
    const worker = readFileSync(join(import.meta.dirname, '../src/cook/game/cookWorker.ts'), 'utf8');
    expect(worker).toMatch(/existing !== undefined && verdictAdmits\(existing, options\.validator\)/u);
    expect(worker).toMatch(/!verdictAdmits\(heldDonor, options\.validator\)/u);
  });
});

// QA 11-26 row 93: the index at a moved cook hash already held the stale verdict, and the immutable write kept it.
// FER14 (v0.1.108): cook-ahead re-judged the indexes under a newer main's validator mid-release, and replacing the verdict made
// the release's page refuse 26 of 27 zones. A re-judge adds its validator's row and keeps every row the index had.
test('a recook under another validator adds its admission row to the same-output index, and loses none', async () => {
  const objects = new Map<string, Uint8Array>();
  const store = {
    has: async (key: string) => objects.has(key),
    get: async (key: string) => objects.get(key),
    put: async (key: string, body: Uint8Array) => { objects.set(key, body); },
    putImmutable: async (key: string, body: Uint8Array) => { if (!objects.has(key)) objects.set(key, body); },
    list: async () => [],
    remove: async (key: string) => { objects.delete(key); },
  };
  const ref = { slug: 'glowfen', shardVersion: '0.3.6', cookVersion: '1.21.0', cookHash: hash('a') };
  const index = (revision: string, outputDigest = hash('c')) => ({
    version: 2, ...ref, hash: hash('2'), objects: {}, keys: [], outputDigest, check: { pass: true }, verdict: { revision },
  }) as unknown as Parameters<typeof writeVersionedCook>[2];
  const purged: string[][] = [];
  const purge = async (keys: readonly string[]) => { purged.push([...keys]); };
  const rows = async () => admittedRevisions((await readVersionedCook(store, ref, hash('2'))) ?? {});
  await writeVersionedCook(store, ref, index('4f8ad4ee'), purge);
  expect(await rows()).toEqual(['4f8ad4ee']);
  await writeVersionedCook(store, ref, index('4076dcca'), purge);
  expect(await rows()).toEqual(['4f8ad4ee', '4076dcca']);
  expect(purged).toHaveLength(1);
  const held = (await readVersionedCook(store, ref, hash('2')))!;
  expect(verdictAdmits(held, '4f8ad4ee') && verdictAdmits(held, '4076dcca')).toBe(true);
  await writeVersionedCook(store, ref, index('4076dcca'), purge);
  await writeVersionedCook(store, ref, index('4f8ad4ee'), purge);
  expect(purged).toHaveLength(1);
  await writeVersionedCook(store, ref, index('5ccb4fc1'), purge);
  expect(await rows()).toEqual(['4f8ad4ee', '4076dcca', '5ccb4fc1']);
  await expect(writeVersionedCook(store, ref, index('later', hash('d')))).rejects.toThrow(/Cook output differs/u);
  expect(await rows()).toEqual(['4f8ad4ee', '4076dcca', '5ccb4fc1']);
});

// CM5, v0.1.123's prefill HOLD: open-plot-desert-ruin and thin-ice held verdict-less copy cooks at the new cook hash, and the
// raw cook that carries the verdict was refused as other output. An index no validator admitted gives way to one with a verdict;
// an admitted index never does.
test('a cook with a verdict replaces an index no validator admitted, never an admitted one', async () => {
  const objects = new Map<string, Uint8Array>();
  const store = {
    has: async (key: string) => objects.has(key), get: async (key: string) => objects.get(key),
    put: async (key: string, body: Uint8Array) => { objects.set(key, body); },
    putImmutable: async (key: string, body: Uint8Array) => { if (!objects.has(key)) objects.set(key, body); },
    list: async () => [], remove: async (key: string) => { objects.delete(key); },
  };
  const ref = { slug: 'open-plot-thin-ice', shardVersion: '0.0.3', cookVersion: '1.37.0', cookHash: hash('a') };
  const index = (outputDigest: string, revision?: string) => ({
    version: 2, ...ref, hash: hash('2'), objects: {}, keys: [], outputDigest, check: { pass: true }, ...(revision === undefined ? {} : { verdict: { revision } }),
  }) as unknown as Parameters<typeof writeVersionedCook>[2];
  const purged: string[][] = [];
  const purge = async (keys: readonly string[]) => { purged.push([...keys]); };
  await writeVersionedCook(store, ref, index(hash('c')), purge);
  await expect(writeVersionedCook(store, ref, index(hash('d')), purge)).rejects.toThrow(/Cook output differs/u);
  await writeVersionedCook(store, ref, index(hash('d'), '1db6ae01'), purge);
  expect((await readVersionedCook(store, ref, hash('2')))?.outputDigest).toBe(hash('d'));
  expect(purged).toHaveLength(1);
  await expect(writeVersionedCook(store, ref, index(hash('e'), '1db6ae01'), purge)).rejects.toThrow(/Cook output differs/u);
});

// Meta FAST-ENGINE-RELEASE FER2c: the prefill cooks zones side by side on half the cores, biggest first by last cook seconds.
describe('the prefill\'s slot pool', () => {
  test('is half this machine\'s cores, at least one', () => {
    expect(poolSlots(18)).toBe(9);
    expect(poolSlots(1)).toBe(1);
  });

  test('a pin\'s estimate is its newest index\'s seconds at any cook of its shard version', async () => {
    const at = (cook: string, hashChar: string) => `shards/glowfen/0.3.6/cooks/${cook}/${hash(hashChar)}/index.json`;
    const bodies = new Map([[at('1.36.0', 'e'), {seconds: 400}], [at('1.37.0', 'f'), {seconds: 12}]]);
    const store = {
      list: async (prefix: string) => [{key: at('1.36.0', 'e'), modified: 1}, {key: at('1.37.0', 'f'), modified: 2}].filter(row => row.key.startsWith(prefix)),
      get: async (key: string) => new TextEncoder().encode(JSON.stringify(bodies.get(key))),
    };
    const found = await lastSeconds(store, pins);
    expect(found.get('glowfen')).toBe(12);
    expect(found.has('brasscap-mesa')).toBe(false);
  });

  test('with no index, a pin is estimated from its bytes: a small one takes one slot, a big one asks for the most', async () => {
    const empty = {list: async () => [], get: async () => undefined};
    const sized = [{slug: 'sunscar-dunes', shardVersion: '1', hash: hash('a'), bytes: 14_400_000}, {slug: 'pine-hollow', shardVersion: '1', hash: hash('b'), bytes: 227_300_000}];
    const found = await lastSeconds(empty, sized);
    expect(found.get('sunscar-dunes')).toBeCloseTo(7.2);
    expect(found.get('pine-hollow')).toBeCloseTo(113.65);
    expect(jobSlots(9, found.get('sunscar-dunes'))).toBe(1);
    expect(jobSlots(9, found.get('pine-hollow'))).toBeGreaterThan(1);
  });
});

// Meta FAST-ENGINE-RELEASE FER2c: v0.1.108 held when cooked.wildshard.io served 27 indexes cached for a year under the old
// validator while R2 held the new one: every zone cooked "present" and the prefill still found none. The prefill reads R2.
describe('the prefill reads each index from the store the worker writes', () => {
  const body = (revision: string) => new TextEncoder().encode(JSON.stringify({verdict: {revision}}));
  test('a direct store wins over a stale CDN copy', async () => {
    const cdn = async () => body('old');
    expect(await indexReader({get: async () => body('new')}, cdn)('k')).toEqual({status: 200, revision: 'new', revisions: ['new']});
    expect(await indexReader({get: async () => undefined}, cdn)('k')).toEqual({status: 404});
  });
  test('it reads every validator the index admits by', async () => {
    const both = new TextEncoder().encode(JSON.stringify({verdict: {revision: 'old'}, verdicts: {new: {revision: 'new'}}}));
    expect(await indexReader({get: async () => both}, async () => undefined)('k')).toEqual({status: 200, revision: 'old', revisions: ['old', 'new']});
    expect(await missingCooks(pins, recipe, async () => ({status: 200, revisions: ['old', 'new']}), 'new')).toEqual([]);
  });
  test('with no direct store it reads the CDN', async () => {
    expect(await indexReader(undefined, async () => body('cdn'))('k')).toEqual({status: 200, revision: 'cdn', revisions: ['cdn']});
    expect(await indexReader(undefined, async () => undefined)('k')).toEqual({status: 404});
  });
});
