// oxlint-disable-next-line import/no-nodejs-modules -- The test owns a small folder store.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The test stages a made-up cook output in its own folder.
import {dirname, join, resolve} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {folderStore} from '../src/cook/game/packStore';
import {publishCooked} from '../src/cook/game/publishCooked';
import {objectHeaders, type CookIndex} from '../src/cook/game/cookWorker';
import {cookedIndexKey, cookedZoneCommon, type CookedShardRef} from '../src/shared/game/shardfile/cookedPackPaths';
import {legacyDouble} from '@wildshard/engine/test/FakeGame';

// Meta CACHE-FRIENDLY-COOK-BUCKET CK3 (J545): same bytes, same address. A made-up two-file zone (J507: no zone snapshot) is
// published under two cook versions and two shard versions; every object key must hold still, so a phone's cache and the edge
// keep every unchanged file. A key that carries a cook or shard version again (the 11-28 regression: 92.4 MB re-downloaded for
// 0.92 MB changed) fails here.

const scratch = resolve('tmp/cook-same-address');
mkdirSync(scratch, {recursive: true});
const root = mkdtempSync(join(scratch, 'run-'));
afterAll(() => {rmSync(root, {recursive: true, force: true});});

const files = [
  {path: 'assets/made-up/tex/stone.png', body: 'stone pixels', common: true, mount: true},
  {path: 'assets/spawn/parts/0123456789abcdef.pack.br', body: 'part bytes'},
] as const;

function stage(at: string): void {
  for (const file of files) {
    const out = join(at, file.path); mkdirSync(dirname(out), {recursive: true}); writeFileSync(out, file.body);
  }
}

async function publish(store: ReturnType<typeof folderStore>, ref: CookedShardRef): Promise<Readonly<Record<string, string>>> {
  const at = join(root, `${ref.slug}-${ref.shardVersion}-${ref.cookVersion}`);
  stage(at);
  const index = legacyDouble<CookIndex>({slug: ref.slug, hash: 'b'.repeat(64), check: {...legacyDouble<NonNullable<CookIndex['check']>>({pass: true})}});
  const out = await publishCooked({store, headers: objectHeaders, parallel: async (rows, run) => {await Promise.all(rows.map(run));}},
    ref, index, 'c'.repeat(64), at, files.map(file => ({path: file.path, file: file.path, ...('common' in file ? {common: true, mount: true} : {})})));
  return out.objects;
}

test('CK3: a cook bump and a republish keep every object key; only the index moves', async () => {
  const store = folderStore(join(root, 'r2'));
  const first: CookedShardRef = {slug: 'made-up', shardVersion: '0.1.0', cookVersion: '1.0.0', cookHash: '1'.repeat(64)};
  const bumped = {...first, cookVersion: '1.1.0', cookHash: '2'.repeat(64)};
  const republished = {...bumped, shardVersion: '0.2.0'};
  const [a, b, c] = [await publish(store, first), await publish(store, bumped), await publish(store, republished)];
  expect(b).toEqual(a);
  expect(c).toEqual(a);
  expect(new Set([first, bumped, republished].map(cookedIndexKey)).size).toBe(3);
  // The store holds each file once, across all three.
  expect((await store.list(cookedZoneCommon('made-up'))).map(row => row.key).sort()).toEqual([...new Set(Object.values(a))].sort());
  for (const ref of [first, bumped, republished]) {
    for (const key of Object.values(await publish(store, ref))) {
      expect(key.startsWith(cookedZoneCommon(ref.slug))).toBe(true);
      expect(key).not.toContain(`/${ref.cookVersion}/`);
      expect(key).not.toContain(`/${ref.shardVersion}/`);
      expect(key).not.toContain(ref.cookHash);
    }
  }
});
