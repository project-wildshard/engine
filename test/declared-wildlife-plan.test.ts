import { expect, test } from 'vitest';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';

// HOST-AUDIT HA3: a wildlife population stands from the shard's own `population.wildlife` plan row. The engine no longer
// synthesises one from the files alone (ONE-FORMAT OF29e's fallback); every pinned shard with the files declares its row.
const FILES = { file: 'actors/wildlife.json', crowd: { json: 'actors/herd.json', binary: 'actors/herd.bin' } } as const;
function product(files: readonly string[]) {
  const source = emptyShardfile({ slug: 'steppe', name: 'Steppe', author: 'Fixture', revision: 1, seed: 7 });
  const named = new Map(files.map(file => [file, { hash: '0'.repeat(64), url: `https://example.invalid/${file}` }]));
  return createShardFolder({ slug: source.identity.slug, revision: 1, shardfile: source, sections: new Map(), files: named,
    read: () => Promise.reject(new Error('No fixture read permitted')) });
}
const all = [FILES.file, FILES.crowd.json, FILES.crowd.binary];

test('a plan naming its wildlife keeps its own row', () => {
  const own = { kind: 'population.wildlife', file: FILES.file, crowd: { ...FILES.crowd }, navSteer: false,
    frame: { id: 'shard.steppe.wildlife', after: [], before: [] } };
  expect(admitClientPlan({ version: 1, features: [own] }, product(all)).features.filter(row => row.kind === 'population.wildlife')).toEqual([own]);
});

test('wildlife files with no plan row stand no population', () => {
  expect(admitClientPlan({ version: 1, features: [] }, product(all)).features.some(row => row.kind === 'population.wildlife')).toBe(false);
});
