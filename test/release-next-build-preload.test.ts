// oxlint-disable-next-line import/no-nodejs-modules -- The guard reads the server's own source for its wiring.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BUNDLE_PRELOAD, PRELOAD_FLAG, preloadNextBuild, preloadShards, type NextBuildPreload } from '../src/server/host/dedicated/releaseFile';
import type { ReleaseFile } from '../src/shared/host/releaseRows';

// Meta odd-jobs 2026-11-30 row 8 (F15): production on v0.1.104 (4373090d2) read v0.1.105's packs with its own reader, which knew no
// zone store (cook 1.33.0, J545), and refused every look for 45 minutes: `Cook object outside its shard version:
// assets/pine-hollow/baked/far-impostor.png`. A new build's packs are now read by that build's own bundle.
const OLD = '4373090d258b00b866bb791105ae5e7808f36bf6', NEW = '07264dbf5867a359b044dfe1b2e596bcda318ea9';
const next = (engineBuild = NEW): ReleaseFile => ({ channel: 'production', serial: 59, engineBuild, saveEpoch: 2, shards: [{ slug: 'pine-hollow', revision: 7 }] });

function ports(identity: unknown, code: number | null = 0): { options: Omit<NextBuildPreload, 'next' | 'build'>; runs: { main: string; args: readonly string[]; build: string }[]; own: number[] } {
  const runs: { main: string; args: readonly string[]; build: string }[] = [], own: number[] = [];
  return { runs, own, options: { home: '/var/lib/wildshard/production', shards: ['pine-hollow', 'sunscar-dunes'], log: () => undefined,
    identity: () => identity instanceof Error ? Promise.reject(identity) : Promise.resolve(identity),
    run: (main, args, build) => { runs.push({ main, args, build }); return Promise.resolve(code); },
    inProcess: () => { own.push(1); return Promise.reject(new Error('Cook object outside its shard version: assets/pine-hollow/baked/far-impostor.png')); } } };
}

test('F15: a new build with the mark reads its own packs; the old reader never sees them', async () => {
  const { options, runs, own } = ports({ engineBuild: NEW, preload: BUNDLE_PRELOAD });
  await expect(preloadNextBuild({ ...options, build: OLD, next: next() })).resolves.toBe('bundle');
  expect(own, 'the old reader refuses the zone store: it must not be asked').toEqual([]);
  expect(runs).toEqual([{ main: `/var/lib/wildshard/production/bundles/${NEW}/main.mjs`, args: [PRELOAD_FLAG, 'pine-hollow,sunscar-dunes'], build: NEW }]);
});

test('its own build, or an unmarked older bundle, keeps the in-process read', async () => {
  for (const [identity, build] of [[{ engineBuild: NEW }, OLD], [new Error('ENOENT'), OLD], [{ engineBuild: OLD, preload: 1 }, OLD], [{ engineBuild: NEW, preload: 1 }, NEW]] as const) {
    const { options, runs, own } = ports(identity);
    await expect(preloadNextBuild({ ...options, build, next: next() })).rejects.toThrow(/outside its shard version/u);
    expect(runs).toEqual([]);
    expect(own).toEqual([1]);
  }
});

test('a bundle that refuses its own packs stops the move, so the watch tries again and everyone plays on', async () => {
  const { options } = ports({ engineBuild: NEW, preload: BUNDLE_PRELOAD }, 1);
  await expect(preloadNextBuild({ ...options, build: OLD, next: next() })).rejects.toThrow(/refused its own packs \(exit 1\)/u);
  await expect(preloadNextBuild({ ...options, shards: ['pine-hollow; reboot'], build: OLD, next: next() })).rejects.toThrow(/Invalid shard slug/u);
  await expect(preloadNextBuild({ ...options, build: OLD, next: next('../etc') })).rejects.toThrow(/Invalid next release build/u);
});

test('the preload argument names shards only', () => {
  expect(preloadShards(['node', 'main.mjs'])).toBeUndefined();
  expect(preloadShards(['node', 'main.mjs', PRELOAD_FLAG, 'pine-hollow,_mossgate'])).toEqual(['pine-hollow', '_mossgate']);
  expect(preloadShards(['node', 'main.mjs', PRELOAD_FLAG, ''])).toEqual([]);
  expect(() => preloadShards(['node', 'main.mjs', PRELOAD_FLAG, '../x'])).toThrow(/Invalid shard slug/u);
});

test('the server wires it: the watch preloads through the new bundle, `--preload` exits before a save opens, the bundle carries the mark', () => {
  const main = readFileSync('src/server/host/dedicated/main.ts', 'utf8');
  const changed = main.slice(main.indexOf('changed: async (next, shards)'), main.indexOf('world.beginGrace(next.engineBuild)'));
  expect(changed).toContain('preloadNextBuild(');
  expect(changed.indexOf('preloadNextBuild('), 'the in-process read is only its fallback').toBeLessThan(changed.indexOf('readPackFolder('));
  const exits = main.indexOf('const preloading = preloadShards(process.argv)');
  expect(exits).toBeGreaterThan(-1);
  for (const later of ['openPlayerSaves(', 'createServer(', 'new Worker(', 'serverSentry(']) expect(main.indexOf(later), later).toBeGreaterThan(exits);
  expect(readFileSync('src/scripts/build-server.mjs', 'utf8')).toMatch(new RegExp(`JSON\\.stringify\\(\\{ engineBuild: values\\.build, preload: ${String(BUNDLE_PRELOAD)} \\}\\)`, 'u'));
});
