// oxlint-disable-next-line import/no-nodejs-modules -- A release is signed by a real key.
import { generateKeyPairSync, sign } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The guard reads the server's own source for its wiring.
import { readFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The move reads a real next bundle on disk.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
// oxlint-disable-next-line import/no-nodejs-modules -- Its scratch home.
import { tmpdir } from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Its bundle folder.
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { BUNDLE_PRELOAD, PRELOAD_FLAG, preloadNextBuild, preloadShards, readReleaseFile, releaseMove, ReleaseWatch, type NextBuildPreload } from '../src/server/host/dedicated/releaseFile';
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
  // QA 11-30 row 4: the watch's move is `releaseMove`, which the test above drives
  const changed = main.slice(main.indexOf('changed: (next, shards) => releaseMove('), main.indexOf('} });\n// SA33'));
  expect(changed).toContain('releaseMove(');
  expect(changed).toContain('world.beginGrace(nextBuild)');
  expect(changed.indexOf('inProcess:'), 'the in-process read is only its fallback').toBeLessThan(changed.indexOf('readPackFolder('));
  const exits = main.indexOf('const preloading = preloadShards(process.argv)');
  expect(exits).toBeGreaterThan(-1);
  for (const later of ['openPlayerSaves(', 'createServer(', 'new Worker(', 'serverSentry(']) expect(main.indexOf(later), later).toBeGreaterThan(exits);
  expect(readFileSync('src/scripts/build-server.mjs', 'utf8')).toMatch(new RegExp(`JSON\\.stringify\\(\\{ engineBuild: values\\.build, preload: ${String(BUNDLE_PRELOAD)} \\}\\)`, 'u'));
});

// QA 11-30 row 4: production's move to v0.1.107 restarted with no `release.preloaded` and no `release.preload-own`. The server that ran
// the watch was v0.1.105 (07264dbf5), cut before F15 (56287c113): the old build's watch does the move, so v0.1.108 (served by
// v0.1.107) is the first move to run it. This drives a newer signed release through the server's own watch and move, with a real
// next bundle on disk, and shows that bundle reads its packs before the countdown starts.
test('QA 11-30 row 4: the running watch has the next bundle read its packs before the countdown', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519'), key = publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
  const home = await mkdtemp(join(tmpdir(), 'ws-release-move-')), events: string[] = [], lines: Record<string, unknown>[] = [];
  try {
    const bundle = join(home, 'bundles', NEW), file = join(home, 'release.json');
    await mkdir(bundle, { recursive: true });
    await writeFile(join(bundle, 'bundle.json'), JSON.stringify({ engineBuild: NEW, preload: BUNDLE_PRELOAD }));
    // the next bundle's `--preload`: its own build, the shards it was asked for
    await writeFile(join(bundle, 'main.mjs'), `import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(join(home, 'preloaded'))}, JSON.stringify({ build: process.env.WILDSHARD_BUILD, argv: process.argv.slice(2) }) + '\\n');`);
    const publish = async (release: ReleaseFile): Promise<void> => {
      const body = JSON.stringify(release);
      await writeFile(file, JSON.stringify({ body, signature: sign(null, Buffer.from(body), privateKey).toString('hex') }));
    };
    const serving = next(OLD);
    await publish({ ...serving, serial: 58 });
    const watch = new ReleaseWatch({ serving: { ...serving, serial: 58 }, everyMs: 3_600_000,
      read: async () => readReleaseFile(await readFile(file, 'utf8'), key),
      requiredShards: release => release.shards.map(row => row.slug),
      failed: error => { events.push(`failed:${String(error)}`); },
      changed: releaseMove({ build: OLD, home, inProcess: () => { events.push('in-process'); return Promise.resolve(); },
        log: line => { lines.push(line); events.push(String(line['at'])); },
        beginGrace: build => { events.push(`grace:${build}`); } }) });
    try {
      await watch.look();
      expect(events, 'the release it serves moves nothing').toEqual([]);
      await publish(next());
      await watch.look();
      const preloaded = (await readFile(join(home, 'preloaded'), 'utf8')).trim().split('\n').map(line => JSON.parse(line) as unknown);
      expect(preloaded).toEqual([{ build: NEW, argv: [PRELOAD_FLAG, 'pine-hollow'] }]);
      expect(events, 'the preload, then the countdown; the old reader never reads').toEqual(['release.preloaded', `grace:${NEW}`]);
      expect(lines[0]).toMatchObject({ at: 'release.preloaded', build: NEW, serial: 59, via: 'bundle' });
      await watch.look();
      expect(events, 'once').toHaveLength(2);
    } finally { watch.dispose(); }
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('QA 11-30 row 4: a move the old reader reads (a flip, an unmarked bundle) still logs its preload before the countdown', async () => {
  const events: string[] = [];
  const move = releaseMove({ build: NEW, home: '/nowhere', inProcess: () => { events.push('in-process'); return Promise.resolve(); },
    log: line => { events.push(`${String(line['at'])}:${String(line['via'])}`); }, beginGrace: build => { events.push(`grace:${build}`); } });
  await move(next(NEW), ['pine-hollow']);
  expect(events).toEqual(['in-process', 'release.preloaded:own', `grace:${NEW}`]);
});
