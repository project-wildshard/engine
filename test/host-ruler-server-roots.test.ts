// HOST-RULER HR2: a built product's server roots, from the host ids its native-assembly.json declares.
// oxlint-disable-next-line import/no-nodejs-modules -- Reads the live pins' catalogue and section lists.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { unresolvedRoots } from '../src/scripts/host-ruler/roots.mjs';
import { builtFolder } from '../src/test/game/builtFolder';
import { ENCOUNTERS, NATIVE_ASSEMBLY_ROOT, QUEST_TABLE, nativeAssemblyRoots, folderServerRoots, serverRootsFrom, standHostIds, tableQuestHostIds } from '../src/scripts/host-ruler/server-roots.mjs';
import { standHostRows } from '../src/shared/game/shardfile/encounterStands';
import { hasNativeAssembly, standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { tableQuestHosts } from '../src/shared/game/quest/tableServer';
import { liveSection } from './fixtures/livePin';

const table = nativeAssemblyRoots();
const hostRoots = (dir: string) => folderServerRoots(`test/fixtures/host-ruler/${dir}`, table);
const ownModules = (roots: ReturnType<typeof hostRoots>) => new Set(roots.roots.filter(row => row.from !== NATIVE_ASSEMBLY_ROOT).map(row => row.module));

describe('nativeAssemblyHosts.ts read statically', () => {
  test('every case is attributed, every imported binding is reached, every root resolves', () => {
    // a floor that proves the static read found the table, not a ratchet: HOST-AUDIT D steps delete hosts (HA19 left 40)
    expect(table.hosts.size).toBeGreaterThan(30);
    expect([...table.hosts].filter(([, entry]) => entry.unplaced.length > 0)).toEqual([]);
    expect(table.unattributed).toEqual([]);
    expect(unresolvedRoots([...table.hosts.values()].flatMap(entry => entry.roots))).toEqual([]);
    expect(unresolvedRoots(table.shared)).toEqual([]);
  });
  test('a case roots only the bindings its body uses, through helpers, never its types', () => {
    expect(table.hosts.get('water.sea')?.roots).toEqual([
      { module: 'src/server/game/shardfile/declaredClimate.ts', bindings: ['hostWaterClock'] },
      { module: 'src/server/game/shardfile/nativeAssemblyInput.ts', bindings: ['need'] },
      { module: 'src/shared/engine/world/water/declared.ts', bindings: ['declaredWaterBody'] },
      { module: 'src/shared/engine/world/waves.ts', bindings: ['waveHeight'] },
    ].sort((a, b) => a.module.localeCompare(b.module)));
    // riding.elites calls prepareRidingElites -> nativeEliteCore -> eliteDrops; installGroundBoss appears only in a type.
    const elites = table.hosts.get('riding.elites')?.roots.flatMap(row => row.bindings) ?? [];
    expect(elites).toEqual(expect.arrayContaining(['NativeEliteRoster', 'eliteDrops', 'EliteCore', 'pageStateOf', 'strikeFromData']));
    expect(elites).not.toContain('installGroundBoss');
    // nativeAssembly.ts reads the patrol's intake only when encounter.patrol is declared.
    expect(table.hosts.get('encounter.patrol')?.roots.flatMap(row => row.bindings)).toEqual(expect.arrayContaining(['readPatrolIntake', 'withEncounters']));
    expect(table.shared.flatMap(row => row.bindings)).not.toContain('readPatrolIntake');
    // The dispatcher is the table, never a shared user: following it would reach every host's imports.
    expect(table.shared.some(row => row.module === 'src/server/game/shardfile/nativeAssemblyHosts.ts')).toBe(false);
  });
  test('a case it cannot attribute, and a host id with no case, are unmeasured, never shared', () => {
    const source = `import { a } from './nativeAssemblyInput';\nimport { b } from './nativeRuntimeLoans';\n`
      + `export async function prepareAssemblyFeature(row, at) { switch (row.host) {\n`
      + `  case 'x.one': case 'x.two': return run => a(run);\n`
      + `  case 'x.mystery': return run => hidden(run);\n`
      + `  case 'x.shadow': { const b = 1; return run => a(b); }\n`
      + `  default: throw new Error('Unknown'); } }\n`;
    const fake = nativeAssemblyRoots({ hosts: { path: 'src/server/game/shardfile/nativeAssemblyHosts.ts', source } });
    expect(fake.hosts.get('x.one')).toEqual(fake.hosts.get('x.two'));
    expect(fake.hosts.get('x.one')?.unplaced).toEqual([]);
    const roots = serverRootsFrom({ slug: 'fake', hosts: ['x.one', 'x.mystery', 'x.shadow', 'x.nowhere'] }, fake);
    expect(roots.unmeasured.map(row => row.host)).toEqual(['x.mystery', 'x.shadow', 'x.nowhere']);
    expect(roots.unmeasured[0]?.reason).toContain('hidden');
    expect(roots.roots.filter(row => row.from !== NATIVE_ASSEMBLY_ROOT)).toEqual([{ from: 'host:x.one', module: 'src/server/game/shardfile/nativeAssemblyInput.ts', bindings: ['a'] }]);
  });
  // HOST-AUDIT (lane stack-polish): a deleted host's case is gone, so what only the plan's own step reaches (ha17-5's
  // environment law, ha17-8's hunt law, ha17-9's elites) was unattributed: nativeAssembly.ts calls the step, so it roots.
  test('a hosts-file step nativeAssembly.ts calls roots what it reaches: shared, or under its gating id', () => {
    const hosts = { path: 'src/server/game/shardfile/nativeAssemblyHosts.ts', source: `import { a } from './nativeAssemblyInput';\n`
      + `import { b } from './nativeRuntimeLoans';\nimport { c } from './declaredMountStep';\nconst law = run => b(run);\n`
      + `export async function prepareDeclaredThing(at) { return run => law(run); }\n`
      + `export async function prepareDeclaredMount(at) { return run => c(run); }\n`
      + `export async function prepareAssemblyFeature(row, at) { switch (row.host) {\n  case 'riding.roster': return run => a(run);\n`
      + `  default: throw new Error('Unknown'); } }\n` };
    const assembly = { path: 'src/server/game/shardfile/nativeAssembly.ts', source: `import { prepareAssemblyFeature, prepareDeclaredThing, `
      + `prepareDeclaredMount } from './nativeAssemblyHosts';\nimport { readPatrolIntake, readSlotIntake, readWindIntake, withEncounters, `
      + `declaredTrail, prepareDeclaredTrail } from './nativeAssemblyInput';\n` };
    const fake = nativeAssemblyRoots({ hosts, assembly });
    expect(fake.unattributed).toEqual([]);
    expect(fake.shared).toContainEqual({ module: 'src/server/game/shardfile/nativeRuntimeLoans.ts', bindings: ['b'] });
    expect(fake.hosts.get('riding.roster')?.roots).toContainEqual({ module: 'src/server/game/shardfile/declaredMountStep.ts', bindings: ['c'] });
    expect(fake.shared.flatMap(row => row.bindings)).not.toContain('c');
    // the dispatcher is never followed: its cases are the per-host roots
    expect(fake.shared.flatMap(row => row.bindings)).not.toContain('a');
  });
  test('code the reader cannot attribute refuses: import(), recursion, a fall-through to default', () => {
    const hosts = (body: string) => ({ path: 'src/server/game/shardfile/nativeAssemblyHosts.ts', source: `export async function prepareAssemblyFeature(row, at) { switch (row.host) {\n${body}\n} }\n` });
    expect(() => nativeAssemblyRoots({ hosts: hosts(`case 'x': return import('./nativeRuntimeLoans');`) })).toThrow('import()');
    // HA5: the one read shape, `const { a } = await import('x')`, roots its names under its own case
    const lazy = nativeAssemblyRoots({ hosts: hosts(`case 'x': { const { installGrapple } = await import('../grapple/native'); return run => installGrapple(run); }\ncase 'y': return run => run;`) });
    expect(lazy.hosts.get('x')).toEqual({ roots: [{ module: 'src/server/game/grapple/native.ts', bindings: ['installGrapple'] }], unplaced: [] });
    expect(lazy.hosts.get('y')?.roots).toEqual([]);
    expect(() => nativeAssemblyRoots({ hosts: { ...hosts(`case 'x': return f();`), source: `const f = () => f();\n${hosts(`case 'x': return f();`).source}` } })).toThrow('recursive');
    expect(() => nativeAssemblyRoots({ hosts: hosts(`case 'x': default: throw new Error('no');`) })).toThrow('fall through to default');
  });
});

describe('product server roots', () => {
  test('two fixture products declaring different host ids reach disjoint import sets', () => {
    const a = hostRoots('native-a'), b = hostRoots('native-b');
    expect([a.hosts, b.hosts]).toEqual([['day.toon'], ['grapple', 'decisions']]);
    const [own, other] = [ownModules(a), ownModules(b)];
    expect(own.size).toBeGreaterThan(0);
    expect(other.size).toBeGreaterThan(0);
    expect([...own].filter(module => other.has(module))).toEqual([]);
    expect(own.has('src/shared/engine/world/dayCycle.ts')).toBe(true);
    expect(other.has('src/server/game/grapple/native.ts')).toBe(true);
    // Both share only the @native-assembly root.
    expect(a.roots.filter(row => row.from === NATIVE_ASSEMBLY_ROOT)).toEqual(b.roots.filter(row => row.from === NATIVE_ASSEMBLY_ROOT));
  });
  test('a product with no plan file reads its hosts from server/world and the family sections (FP16, FP21)', () => {
    const roots = hostRoots('native-world');
    expect(roots.hosts).toEqual(['quest.composition', 'boss.ground', 'decisions', 'commands', 'collision']);
    expect(roots.unmeasured).toEqual([]);
  });
  test('a product without a native assembly reaches no server roots', () => {
    expect(hostRoots('fixture-product')).toMatchObject({ hosts: [], roots: [], unmeasured: [] });
  });
  // ZONE-SNAPSHOTS ZS10 (J507): the live pins, not trimmed copies of old revisions.
  test.each(['pine-hollow', 'driftwood-isle'])('real product %s: every host id resolves', slug => {
    const roots = folderServerRoots(builtFolder(slug), table);
    expect(roots.slug).toBe(slug);
    expect(roots.hosts.length).toBeGreaterThan(0);
    expect(roots.unmeasured).toEqual([]);
    for (const id of roots.hosts) expect(table.hosts.has(id)).toBe(true);
    expect(unresolvedRoots(roots.modules)).toEqual([]);
  });
  // HOST-AUDIT HA19 (format 0.118): Driftwood r28's quest table stands its quest family; the ruler reads the ids the engine does
  test('a quest table with a server frame stands the quest family as nativeAssembly.ts does', () => {
    const section = liveSection('driftwood-isle', QUEST_TABLE), ids = tableQuestHostIds(section);
    expect(ids).toEqual((tableQuestHosts(section) ?? []).map(row => row['host']));
    expect(ids).toEqual(['quest.chapter', 'quest.kill-steps', 'quest.composition']);
    expect(folderServerRoots(builtFolder('driftwood-isle'), table).hosts).toEqual([...ids, 'decisions', 'commands']);
    expect(tableQuestHostIds({ quests: { servers: [{ id: 'server' }] } })).toEqual([]);
    expect(tableQuestHostIds(undefined)).toEqual([]);
  });
  // HOST-AUDIT HA18 (lane f114-pins2): Pine r41's encounter rows stand its fights (no server/boss); the ruler reads the
  // ids the engine does, on every live pin
  test('encounter stands stand the fight hosts as nativeAssembly.ts does', () => {
    const pins = (JSON.parse(readFileSync('test/pins/catalogue.json', 'utf8')) as { shards: { slug: string }[] }).shards;
    for (const { slug } of pins) {
      const listed = (JSON.parse(readFileSync(`${builtFolder(slug)}/shard.json`, 'utf8')) as { sections: { name: string }[] }).sections.some(row => row.name === ENCOUNTERS);
      const section = listed ? liveSection(slug, ENCOUNTERS) : undefined;
      const stood = [...standHostRows((section as { encounters?: Parameters<typeof standHostRows>[0] } | undefined)?.encounters ?? []).values()].flat().map(row => row['host']);
      expect(standHostIds(section).sort(), slug).toEqual(stood.sort());
      for (const id of stood) expect(folderServerRoots(builtFolder(slug), table).hosts, slug).toContain(id);
    }
    expect(standHostIds(liveSection('pine-hollow', ENCOUNTERS)).length).toBeGreaterThan(0);
    expect(standHostIds(undefined)).toEqual([]);
  });
  // HOST-AUDIT (lane f114-pins2): the ruler's host ids are the hosts nativeAssembly.ts stands, on every live pin (Nalati
  // r27's roster rides in its boot rows, with no server/riding section)
  test('every live pin\'s measured hosts are the hosts standingHosts stands', async () => {
    const pins = (JSON.parse(readFileSync('test/pins/catalogue.json', 'utf8')) as { shards: { slug: string }[] }).shards;
    for (const { slug } of pins) {
      const dir = builtFolder(slug), product = await loadHeadlessFolder(dir);
      const stood = hasNativeAssembly(product) ? (await standingHosts(product)).map(row => row.host) : [];
      expect([...new Set(folderServerRoots(dir, table).hosts)].sort(), slug).toEqual([...new Set(stood)].sort());
    }
  });
});
