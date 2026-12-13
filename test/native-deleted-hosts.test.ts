// HOST-AUDIT D steps: a host the engine deleted is refused by name wherever a native world names it, a family section or
// a kept plan file, before anything is read. HA17: `riding.mounted`, whose place the declared mount (a species row's
// `mount`) stands in.
import { expect, test } from 'vitest';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { standsDeclaredMount } from '../src/server/game/shardfile/declaredMountStep';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const WORLD = { version: 1, level: { speed: 1, ground: { size: 1, height: 0 } }, terrain: { kind: 'flat' }, navigation: 'shard', entries: {} };
const PLAN_FILE = 'server/native-assembly.json';

function product(sections: Readonly<Record<string, unknown>>, files: Readonly<Record<string, unknown>> = {}): ShardFolder {
  const bytes = (name: string): Uint8Array => new TextEncoder().encode(JSON.stringify(files[name]));
  return { has: (name: string) => Object.hasOwn(sections, name), section: (name: string) => sections[name],
    hasFile: (name: string) => Object.hasOwn(files, name), file: (name: string) => Promise.resolve(bytes(name)) } as unknown as ShardFolder;
}
const riding = (hosts: readonly unknown[]): ShardFolder => product({ 'server/world': WORLD, 'server/riding': { version: 1, hosts } });

test('HA17: a riding section naming riding.mounted is refused by name; the roster alone stands', async () => {
  await expect(standingHosts(riding([{ host: 'riding.roster' }, { host: 'riding.mounted', profile: { file: 'riding/profile.json' } }])))
    .rejects.toThrow(/riding\.mounted, deleted \(HOST-AUDIT HA17\)/);
  expect((await standingHosts(riding([{ host: 'riding.roster' }]))).map(row => row.host)).toEqual(['riding.roster']);
});

test('HA17: a kept plan file naming riding.mounted is refused by name', async () => {
  const plan = { kind: 'native-assembly', ...WORLD, version: undefined, features: [{ host: 'riding.roster' }, { host: 'riding.mounted', profile: { file: 'riding/profile.json' } }] };
  await expect(standingHosts(product({}, { [PLAN_FILE]: plan }))).rejects.toThrow(/riding\.mounted, deleted \(HOST-AUDIT HA17\)/);
});

test('HA17: the declared mount stands beside any roster whose species declares a mount', () => {
  const shard = (mount: boolean) => ({ rows: { species: [{ kind: 'horse', ...(mount ? { mount: {} } : {}) }] } }) as unknown as Parameters<typeof standsDeclaredMount>[0];
  expect(standsDeclaredMount(shard(true), ['riding.roster'])).toBe(true);
  expect(standsDeclaredMount(shard(false), ['riding.roster'])).toBe(false);
  expect(standsDeclaredMount(shard(true), ['collision'])).toBe(false);
});
