// Meta QA 11-30 row 5: explore.wildshard.io lists the staging cook's zones from its catalogue's `shards`, and three of them
// (Mirror Salt, Glowfen, Mossgate) have no placement or grid cell. Their entry refused at admission with "Unknown built-in
// instance": `installManifestShardfile` asked the catalogue for a placement's instance instead of the save identity
// admission names for a zone the catalogue does not place (OF10a5).
import { installCatalogueFixture } from './fixtures/bootSetup';
import { installShards, shards } from '../src/client/game/shard/list';
import { game, setActiveChunk } from '../src/client/game/shard/registry';
import { afterEach, expect, test } from 'vitest';
import { emptyShardfile } from '../src/shared/host/author';
import { encodeCanonicalJson, hashImmutableBytes } from '../src/shared/host/immutable';
import { outputSectionPayloads } from '@wildshard/format/outputFields';
import { parseOutputIndex } from '@wildshard/format/outputIndex';
import { outputIndexEnvelope } from '@wildshard/format/version';
import { installManifestShardfile, shardfileSource } from '../src/client/game/shardfile/clientSource';
import type { ShardfileClientBindings } from '../src/client/game/shardfile/client';
import type { FolderOptions } from '../src/client/game/shardfile/folder';
import { catalogueDocument } from '../src/shared/game/grid/catalogueDocument';
import { installCatalogue } from '../src/shared/game/grid/catalogueSlot';
import { cataloguePlaced } from '../src/shared/game/shardfile/identity';

await installCatalogueFixture();

const BASE = 'https://explore.example.test/shardfiles/mirror-salt/';
const bindings: ShardfileClientBindings = { instance: 'unplaced-zone', recipes: new Map(), items: new Map(),
  voices: () => new Map(), catalogue: [], icon: () => { throw new Error('No fixture items'); } };

/** A built product for `slug`, served from its own shard folder. */
function fixture(slug: string): { options: FolderOptions; index: ReturnType<typeof parseOutputIndex> } {
  const source = emptyShardfile({ slug, name: 'Unplaced zone', author: 'Test', seed: 1, revision: 1 });
  const wires = new Map<string, Uint8Array>();
  const encode = (value: unknown): Uint8Array => new TextEncoder().encode(encodeCanonicalJson(value));
  const sections = [...outputSectionPayloads(source)].map(([name, payload]) => {
    const bytes = encode(payload), path = `sections/${name}.json`; wires.set(path, bytes);
    return { name, path, schema: `wildshard:${name}@1`, hash: hashImmutableBytes(bytes), bytes: bytes.length };
  });
  const index = parseOutputIndex(outputIndexEnvelope({ format: 'wildshard.shardfile', formatVersion: 2, sdk: '0.2', version: source.version,
    identity: source.identity, build: { sourceHash: hashImmutableBytes(encode(source)), validator: 'test' }, requires: source.requires,
    admission: { budgets: source.budgets, serverBudget: source.serverBudget, authorCaps: source.authorCaps, critical: source.critical, library: source.library },
    sections, schemas: [], files: [], runtime: null }));
  wires.set('shard.json', encode(index));
  return { index, options: { base: BASE, offline: false,
    fetch: url => {
      const bytes = wires.get(url.slice(BASE.length));
      return Promise.resolve(bytes === undefined ? new Response(null, { status: 404 }) : new Response(Uint8Array.from(bytes)));
    }, hash: bytes => Promise.resolve(hashImmutableBytes(bytes)) } };
}

afterEach(() => { Reflect.deleteProperty(globalThis, Symbol.for('game.catalogue')); });

test('a catalogue shard with no placement or cell enters under its admitted save identity', async () => {
  // explore's inline catalogue: the cook's zones listed in `shards`, Mirror Salt among them, and placed nowhere
  const shipped = catalogueDocument();
  installCatalogue({ ...shipped, shards: [...shipped.shards ?? [], { slug: 'mirror-salt', name: 'Mirror Salt', uploadNumber: 1, hash: 'a'.repeat(64) }] });
  expect(cataloguePlaced('mirror-salt')).toBe(false);
  const previous = shards(), active = game.shard;
  try {
    const f = fixture('mirror-salt'), manifest = await shardfileSource(f.index, f.options, bindings);
    const installed = await installManifestShardfile({ ...manifest, shardfile: '/shardfiles/mirror-salt/shard.json' }, f.options, bindings);
    expect(installed.slug).toBe('mirror-salt');
  } finally { installShards(previous); setActiveChunk(active.slug); }
});
