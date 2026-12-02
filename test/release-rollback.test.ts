// @vitest-environment node
// Meta LEAN-RELEASE LR6 (D2): one-command rollback. The previous release's file is rebuilt from its own build as the
// publisher builds it; the flip refuses when the target could not read these saves or admit every zone; a dry run names
// every flip. Made-up builds only; nothing is signed or moved.
import {expect, test} from 'vitest';
import {rollbackFlips, rollbackGap, targetRelease} from '../src/scripts/release-rollback.mjs';

const [OLD, NEW] = ['a', 'b'].map(c => c.repeat(40)) as [string, string];
const current = {
  channel: 'staging' as const, serial: 180, engineBuild: NEW, saveEpoch: 2, socket: 'wss://rooms-staging.wildshard.io',
  shards: [{slug: 'pine-hollow', revision: 19, shardVersion: '0.0.18'}, {slug: 'far-reach', revision: 10, shardVersion: '0.0.10'}],
  cook: {version: '1.40.0', hash: 'c'.repeat(64)},
  bundle: {name: `server-staging-${NEW}/engine-server-${NEW}.tar.gz`, sha256: 'd'.repeat(64)},
};
const files: Record<string, unknown> = {
  'test/pins/shardfiles.json': {shards: [{slug: 'pine-hollow', revision: 18, shardVersion: '0.0.17'}, {slug: 'far-reach', revision: 10, shardVersion: '0.0.10'}, {slug: 'dunes', revision: 3}]},
  'save-epoch.json': {saveEpoch: 2},
  'src/cook/game/cook-version.json': {cookVersion: '1.39.0', cookHash: 'e'.repeat(64)},
};
const show = (path: string) => JSON.stringify(files[path]);

test('the target file is the previous build\'s own release at the next serial', () => {
  const bundle = {name: `server-staging-${OLD}/engine-server-${OLD}.tar.gz`, sha256: 'f'.repeat(64)};
  const target = targetRelease(current, {build: OLD, show, bundle});
  expect(target).toMatchObject({channel: 'staging', serial: 181, engineBuild: OLD, saveEpoch: 2, socket: current.socket, bundle,
    cook: {version: '1.39.0', hash: 'e'.repeat(64)}});
  expect(target.shards).toEqual([{slug: 'pine-hollow', revision: 18, shardVersion: '0.0.17'}, {slug: 'far-reach', revision: 10, shardVersion: '0.0.10'}]);
});

test('the flip refuses a target that could not read these saves or admit every zone, and names why', () => {
  const ok = {current, target: {engineBuild: OLD, saveEpoch: 2}, related: true, savesChanged: false, zones: null, page: 'p'};
  expect(rollbackGap(ok)).toBeUndefined();
  expect(rollbackGap({...ok, zones: 'no cooked index at shards/far-reach/0.0.10/cooks/1.39.0/eee/index.json'}))
    .toBe('the target build would not admit every zone: no cooked index at shards/far-reach/0.0.10/cooks/1.39.0/eee/index.json');
  expect(rollbackGap({...ok, target: {engineBuild: OLD, saveEpoch: 1}})).toMatch(/save epoch moved/u);
  expect(rollbackGap({...ok, savesChanged: true})).toMatch(/saves\.lock\.json changed/u);
  expect(rollbackGap({...ok, related: false})).toMatch(/line of history/u);
  expect(rollbackGap({...ok, page: undefined})).toMatch(/no page version tagged aaaaaaaaaa/u);
  expect(rollbackGap({...ok, target: {engineBuild: NEW, saveEpoch: 2}})).toMatch(/already serves/u);
});

test('a dry run names every flip: the file, the rooms, the page, and on production the pointers and Doctor', () => {
  const plan = {from: 'v0.1.116', to: 'v0.1.115', serial: 180, fromBuild: NEW, toBuild: OLD, page: '8bec1f7a', worker: 'wildshard-play-staging'};
  const staging = rollbackFlips({channel: 'staging', ...plan});
  expect(staging).toHaveLength(4);
  expect(staging[0]).toMatch(/^1\. release file: sign staging\.json serial 181 naming aaaaaaaaaa \(v0\.1\.115\)/u);
  expect(staging[1]).toMatch(/^2\. rooms: wait for .*:8443\/health to serve aaaaaaaaaa at serial 181/u);
  expect(staging[2]).toMatch(/^3\. page: wrangler versions deploy 8bec1f7a@100% \(wildshard-play-staging/u);
  expect(staging[3]).toBe('4. receipt: ROLLBACK v0.1.116 to v0.1.115 (staging); the cook is untouched');
  const production = rollbackFlips({channel: 'production', ...plan, worker: 'wildshard-play'});
  expect(production.map(line => line.split(':')[0])).toEqual(['1. release file', '2. rooms', '3. page', '4. pointers', '5. static Doctor', '6. receipt']);
  expect(rollbackFlips({channel: 'staging', ...plan, from: 'v0.1.115', to: 'v0.1.116'}).at(-1)).toMatch(/ROLLFORWARD v0\.1\.115 to v0\.1\.116/u);
});
