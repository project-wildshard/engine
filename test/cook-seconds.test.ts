// oxlint-disable-next-line import/no-nodejs-modules -- The fixture is a folder store on disk.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The fixture is a folder store on disk.
import { tmpdir } from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- The fixture is a folder store on disk.
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cookedStore, readCooks, series, slowerCooks, slowerLine } from '../src/scripts/cook-seconds.mjs';

// ENGINE-BENCHMARKS EB18: the cook seconds trend on fixture indexes in a folder store, read as the real store is.
const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const hash = (char: string) => char.repeat(64);
function store(rows: readonly { slug: string; version: string; cook: string; hash: string; seconds: number | undefined; at: number }[]) {
  const root = mkdtempSync(join(tmpdir(), 'cook-seconds-'));
  folders.push(root);
  for (const row of rows) {
    const folder = join(root, 'shards', row.slug, row.version, 'cooks', row.cook, row.hash), file = join(folder, 'index.json');
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, JSON.stringify(row.seconds === undefined ? { slug: row.slug } : { slug: row.slug, seconds: row.seconds }));
    utimesSync(file, row.at, row.at);
  }
  writeFileSync(join(root, 'shards', 'not-an-index.json'), '{}');
  return cookedStore({}, root);
}

test('a newer cook revision over 25 % slower than the median of the last three flags; a new shard version does not', async () => {
  const cooks = await readCooks(store([
    { slug: 'glowfen', version: '0.3.6', cook: '1.21.0', hash: hash('a'), seconds: 10, at: 1000 },
    { slug: 'glowfen', version: '0.3.6', cook: '1.33.0', hash: hash('b'), seconds: 30, at: 2000 },
    { slug: 'glowfen', version: '0.3.6', cook: '1.37.0', hash: hash('c'), seconds: 10.5, at: 3000 },
    { slug: 'glowfen', version: '0.3.6', cook: '1.37.0', hash: hash('d'), seconds: 9.5, at: 4000 },
    { slug: 'glowfen', version: '0.3.6', cook: '1.37.0', hash: hash('e'), seconds: 14, at: 5000 },
    // A new shard version: its first cook is slower than the old version's, and it is new content, never a flag.
    { slug: 'glowfen', version: '0.3.7', cook: '1.37.0', hash: hash('e'), seconds: 40, at: 6000 },
    // 20 % slower is under the line.
    { slug: 'brasscap-mesa', version: '0.5.21', cook: '1.33.0', hash: hash('b'), seconds: 20, at: 1000 },
    { slug: 'brasscap-mesa', version: '0.5.21', cook: '1.37.0', hash: hash('e'), seconds: 24, at: 2000 },
    // An index with no seconds (a legacy cook) is left out.
    { slug: 'brasscap-mesa', version: '0.5.21', cook: '1.38.0', hash: hash('f'), seconds: undefined, at: 3000 },
  ]), ['brasscap-mesa', 'glowfen', 'far-reach']);
  expect(cooks).toHaveLength(8);
  expect([...series(cooks).keys()]).toEqual(['brasscap-mesa 0.5.21', 'glowfen 0.3.6', 'glowfen 0.3.7']);
  expect(series(cooks).get('glowfen 0.3.6')?.map(row => row.seconds)).toEqual([10, 30, 10.5, 9.5, 14]);
  const flags = slowerCooks(cooks);
  expect(flags.map(flag => [flag.slug, flag.shardVersion, flag.median, flag.before])).toEqual([['glowfen', '0.3.6', 10.5, 3]]);
  expect(slowerLine(flags[0]!, 'v0.1.120')).toBe(`COOK-SLOWER glowfen 0.3.6: 14.0 s at cook 1.37.0 eeeeeeeeee, 1.33x the median 10.5 s of the 3 before (v0.1.120)`);
});

test('the cook version orders before the write time, and a lone cook never flags', async () => {
  const cooks = await readCooks(store([
    { slug: 'glowfen', version: '0.3.6', cook: '1.10.0', hash: hash('b'), seconds: 50, at: 1000 },
    { slug: 'glowfen', version: '0.3.6', cook: '1.9.0', hash: hash('a'), seconds: 10, at: 2000 },
    { slug: 'far-reach', version: '0.0.10', cook: '1.37.0', hash: hash('c'), seconds: 99, at: 1000 },
  ]), ['glowfen', 'far-reach']);
  expect(series(cooks).get('glowfen 0.3.6')?.map(row => row.cookVersion)).toEqual(['1.9.0', '1.10.0']);
  expect(slowerCooks(cooks).map(flag => flag.slug)).toEqual(['glowfen']);
});

test('without a folder or the cook keys it refuses and names the command', () => {
  expect(() => cookedStore({}, undefined)).toThrow(/R2_ACCOUNT_ID.*cook\.env/u);
});
