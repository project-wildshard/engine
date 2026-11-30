// meta ZONE-SIZE-LIMITS ZL7 (J544: every zone fits 100 MB on every tier; J547 (4): refuse, never warn): the cook refuses a zone
// any of whose sets is over the cap on the wire, naming the zone, the tier and set, its bytes and its largest files.
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns its temporary output directory.
import {mkdtempSync, rmSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The per-run temp root.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Output paths.
import {join} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {cookShard, overCapLine, ZONE_DOWNLOAD_CAP} from '../src/cook/game/shardCook';
import {createPartEncoder} from '../src/cook/game/spawnParts';
import {legacyBrasscap} from './fixtures/stale-preparation';

const root = mkdtempSync(join(tmpdir(), 'cook-zone-cap-'));
const encoder = createPartEncoder();
afterAll(async () => { await encoder.close(); rmSync(root, {recursive: true, force: true}); });

test('the cap is the large budget tier\'s 100 MB', () => {
  expect(ZONE_DOWNLOAD_CAP).toBe(100_000_000);
});

test('a set over the cap is named with its tier, bytes and largest files; sets under it pass', () => {
  const file = (url: string, wireBytes: number) => ({url, bytes: wireBytes, hash: url, wireBytes});
  const table = [
    {tier: 'desktop' as const, set: 'whole' as const, rows: [file('/a.glb?v=1', 60_000_000), file('/b.ktx2', 40_000_001)]},
    {tier: 'phone' as const, set: 'whole' as const, rows: [file('/c.glb', 100_000_000)]},
  ];
  expect(overCapLine('z', table)).toBe('Zone z is over the 100,000,000 B download cap (J544): desktop whole set 100,000,001 B; largest: /a.glb 60,000,000 B, /b.ktx2 40,000,001 B');
  expect(overCapLine('z', table.slice(1))).toBeUndefined();
});

test('a tiny zone over the cap fails the cook, and the same zone under it cooks', {timeout: 120_000}, async () => {
  const zone = legacyBrasscap();
  // every byte counts as 10 KB on the wire: the fixture's few MB read as tens of GB
  await expect(cookShard(zone, join(root, 'over'), {wireBytes: (_url, bytes) => bytes.length * 10_000, now: () => 0, encoder, tiers: {}}))
    .rejects.toThrow(/^Zone \S+ is over the 100,000,000 B download cap \(J544\): (?:phone|desktop) (?:entry|whole) set [\d,]+ B; largest: /u);
  const report = await cookShard(zone, join(root, 'under'), {wireBytes: (_url, bytes) => bytes.length, now: () => 0, encoder, tiers: {}});
  expect(report.manifests.every(row => row.wireBytes <= ZONE_DOWNLOAD_CAP)).toBe(true);
});
