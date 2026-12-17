// HOST-AUDIT D steps: a host the engine deleted is refused wherever a native world names it, a family section or a kept
// plan file, before anything is read. HA17: `riding.mounted`, whose place the declared mount (a species row's `mount`)
// stands in. Since format 0.113 (HA17's format half) the format's own host list refuses the name, before the engine's
// by-name check (`DELETED_HOSTS`) is reached; the refusal still names it.
import { expect, test } from 'vitest';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { standsDeclaredMount } from '../src/server/game/shardfile/declaredMountStep';
import { standsDeclaredTrail } from '../src/server/game/shardfile/declaredTrailStep';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const WORLD = { version: 1, level: { speed: 1, ground: { size: 1, height: 0 } }, terrain: { kind: 'flat' }, navigation: 'shard', entries: {} };
const PLAN_FILE = 'server/native-assembly.json';

function product(sections: Readonly<Record<string, unknown>>, files: Readonly<Record<string, unknown>> = {}): ShardFolder {
  const bytes = (name: string): Uint8Array => new TextEncoder().encode(JSON.stringify(files[name]));
  // a built product always carries its shardfile; the encounters' stands (HA18) read it, and these worlds stand none
  return { shardfile: { encounters: [] }, has: (name: string) => Object.hasOwn(sections, name), section: (name: string) => sections[name],
    hasFile: (name: string) => Object.hasOwn(files, name), file: (name: string) => Promise.resolve(bytes(name)) } as unknown as ShardFolder;
}
const riding = (hosts: readonly unknown[]): ShardFolder => product({ 'server/world': WORLD, 'server/riding': { version: 1, hosts } });

// HOST-AUDIT HA17 (lane ha15-6, delete): server/riding lost its last host (`riding.roster`, which the boot rows' `roster`
// stands), so the section is refused whatever it names: the deleted hosts it once refused by name and the roster alike.
test('HA17 (lane ha15-6): a server/riding section is refused, whatever it names', async () => {
  for (const hosts of [[{ host: 'riding.roster' }], [{ host: 'riding.roster' }, { host: 'riding.mounted', profile: { file: 'riding/profile.json' } }],
    [{ host: 'riding.trample', id: 'nalati.trample', radius: 0.55, strength: 1, speedLimit: 30 }], [{ host: 'riding.environment', flatten: 0.85 }],
    [{ host: 'riding.hunt', config: { file: 'server/population.json' } }], [{ host: 'riding.elites-ready' }]])
    await expect(standingHosts(riding(hosts))).rejects.toThrow('names server/riding');
});

test('HA17: a kept plan file naming riding.mounted is refused, naming it', async () => {
  const plan = { kind: 'native-assembly', ...WORLD, version: undefined, features: [{ host: 'riding.mounted', profile: { file: 'riding/profile.json' } }] };
  await expect(standingHosts(product({}, { [PLAN_FILE]: plan }))).rejects.toThrow(/Invalid type: Expected .*but received "riding\.mounted"/s);
});

test('HA17: the declared mount stands beside any roster whose species declares a mount', () => {
  const shard = (mount: boolean) => ({ rows: { species: [{ kind: 'horse', ...(mount ? { mount: {} } : {}) }] } }) as unknown as Parameters<typeof standsDeclaredMount>[0];
  expect(standsDeclaredMount(shard(true), ['riding.roster'])).toBe(true);
  expect(standsDeclaredMount(shard(false), ['riding.roster'])).toBe(false);
  expect(standsDeclaredMount(shard(true), ['collision'])).toBe(false);
});

test('HA17 (lane ha17): the trail stands with the roster', () => {
  expect(standsDeclaredTrail(['riding.roster'])).toBe(true);
});
