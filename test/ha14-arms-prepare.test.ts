import { expect, test } from 'vitest';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';

// HOST-AUDIT HA14 (G7): a shard whose `combat/items` declares `arms` drops `held/slots.json`; its world-prepared claims
// row may still name the file it dropped (readHeldSlots reads the arms first), so the page admits the plan. Nalati's
// `arms` switch stopped here on v0.1.138 ("Held slot preparation requires its declared world sources").
const SLOTS = 'held/slots.json', LIBRARY = 'held/library.json';
const ARMS = { id: 'fixture.arms', slots: [], primary: 'bow', extras: [], unlock: [], mount: [], refills: [], upgrades: [] };

function product(arms: boolean, files: readonly string[]) {
  const source = emptyShardfile({ slug: 'kit-orchard', name: 'Orchard', author: 'Fixture', revision: 1, seed: 7 });
  const shardfile = arms ? { ...source, items: { ...source.items, arms: ARMS } } : source;
  return createShardFolder({ slug: source.identity.slug, revision: 1, shardfile: shardfile as typeof source, sections: new Map(),
    files: new Map(files.map(name => [name, { hash: name, url: `/${name}` }])), read: () => Promise.reject(new Error('No fixture read permitted')) });
}
const plan = { version: 1, features: [
  { kind: 'held.claims.install', claims: 'orchard.claims', preparation: 'world' },
  { kind: 'held.claims.prepare', id: 'orchard.claims', source: { slots: SLOTS, library: LIBRARY } },
] };

test('declared arms stand in for the slots file the claims row still names', () => {
  expect(() => admitClientPlan(plan, product(true, [LIBRARY]))).not.toThrow();
});

test('with no arms the plan is refused, slots file or not, and the library is always required', () => {
  expect(() => admitClientPlan(plan, product(false, [LIBRARY]))).toThrow('Held slot preparation requires its declared world sources');
  expect(() => admitClientPlan(plan, product(true, []))).toThrow('Held slot preparation requires its declared world sources');
  // HA14 delete: the slots file alone no longer stands an arsenal
  expect(() => admitClientPlan(plan, product(false, [SLOTS, LIBRARY]))).toThrow('Held slot preparation requires its declared world sources');
});
