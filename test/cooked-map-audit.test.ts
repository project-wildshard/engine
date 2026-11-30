// MAP-NEXT MN4 and MN6 (J450): the cooked-map audit reads each channel's signed release and placement file, makes its zone table,
// then reads each zone's cooked index (RETIRE-PACKS-BUCKET RP9: the cooked store, as pages read it) and names every zone a page
// would draw without its map. It never touches the network here.
import {expect, test} from 'vitest';
import {auditCookedMaps, auditLines, mapKeys, MISSING} from '../src/scripts/cooked-map-audit.mjs';
import {cookedIndexKey} from '../src/shared/game/shardfile/cookedPackPaths.ts';

const COOKED = 'https://cooked.test/', RELEASES = 'https://releases.test/';
const cook = {version: '1.30.0', hash: 'c'.repeat(64)};
const sha = (n: number): string => n.toString(16).padStart(64, '0');

/** Two channels: production serves glowfen and places _template; staging serves glowfen and pine-hollow and places mossgate.
 *  `drop` removes one map object from a zone's index, `unserved` makes one stored object 404, `noIndex` leaves a zone uncooked. */
function world(options: {drop?: {slug: string; size: 'full' | 'cell'}; unserved?: string; noIndex?: string} = {}): typeof fetch {
  const releases = {
    production: {shards: [{slug: 'glowfen', revision: 1, shardVersion: '0.0.8'}], cells: [{instance: 't', slug: '_template', cell: [1, 1], shardVersion: '0.0.1'}]},
    staging: {shards: [{slug: 'glowfen', revision: 1, shardVersion: '0.0.8'}, {slug: 'pine-hollow', revision: 2, shardVersion: '0.1.0'}],
      cells: [{instance: 'mossgate', slug: 'mossgate', cell: [2, 3], shardVersion: '0.1.25'}]},
  };
  const indexes = new Map<string, string>(), stored = new Set<string>();
  for (const [slug, shardVersion] of [['glowfen', '0.0.8'], ['pine-hollow', '0.1.0'], ['mossgate', '0.1.25'], ['template', '0.0.1']] as const) {
    if (slug === options.noIndex) continue;
    const [full = '', cell = ''] = mapKeys(slug), objects: Record<string, string> = {[`shardfiles/${slug}/shard.json`]: `shards/${slug}/common/${sha(9)}.json`};
    for (const [n, key] of [[1, full], [2, cell]] as const) {
      if (options.drop?.slug === slug && (options.drop.size === 'full') === (key === full)) continue;
      objects[key] = `shards/${slug}/common/${sha(n)}-${slug}.png`;
      stored.add(objects[key]);
    }
    indexes.set(cookedIndexKey({slug, shardVersion, cookVersion: cook.version, cookHash: cook.hash}), JSON.stringify({slug, shardVersion, hash: sha(7), objects}));
  }
  const signed = (body: unknown): Response => new Response(JSON.stringify({body: JSON.stringify(body), signature: 'x'}), {status: 200});
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    for (const [channel, row] of Object.entries(releases)) {
      if (url === `${RELEASES}${channel}.json`) return signed({channel, serial: 4, engineBuild: 'b'.repeat(40), saveEpoch: 1, shards: row.shards, cook});
      if (url === `${RELEASES}${channel}-placements.json`) return signed({version: 1, channel, serial: 2, cells: row.cells});
    }
    if (url.startsWith(COOKED) && init?.method === 'HEAD') {
      const key = url.slice(COOKED.length);
      return new Response(null, {status: stored.has(key) && key !== options.unserved ? 200 : 404});
    }
    const index = /^https:\/\/cooked\.test\/(shards\/.+\/index\.json)\?t=\d+$/u.exec(url);
    if (index !== null) {
      const body = indexes.get(index[1] ?? '');
      return new Response(body ?? '', {status: body === undefined ? 404 : 200});
    }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
}
const audit = (read: typeof fetch): ReturnType<typeof auditCookedMaps> => auditCookedMaps({fetch: read, cooked: COOKED, releases: RELEASES, now: () => 0});

test('every zone of each channel whose index maps and serves both maps is mapped', async () => {
  const rows = await audit(world());
  expect(rows.filter(row => MISSING.includes(row.state))).toEqual([]);
  expect(rows.map(row => `${row.channel} ${row.slug} ${row.from.join('+')}`).sort())
    .toEqual(['production glowfen release', 'production template placed', 'staging glowfen release', 'staging mossgate placed', 'staging pine-hollow release']);
  expect(auditLines(rows).at(-1)).toBe(`staging build ${'b'.repeat(12)}: 3 zones, 3 mapped, 0 missing a map`);
});

test('an index that maps either cooked-map-v1 size to nothing is missing its map, named by slug', async () => {
  for (const size of ['full', 'cell'] as const) {
    const rows = await audit(world({drop: {slug: 'mossgate', size}}));
    const missing = rows.filter(row => MISSING.includes(row.state));
    expect(missing).toMatchObject([{channel: 'staging', slug: 'mossgate', state: 'no-map'}]);
    expect(missing[0]?.detail).toContain(size === 'full' ? 'cooked-map-v1.png' : 'cooked-map-v1-cell.png');
    expect(auditLines(rows).some(line => line.startsWith('MISSING staging mossgate 0.1.25 (placed): no-map'))).toBe(true);
  }
});

test('a mapped object the store does not serve, and a zone with no index at the cook, are missing too', async () => {
  expect((await audit(world({unserved: `shards/glowfen/common/${sha(2)}-glowfen.png`}))).filter(row => MISSING.includes(row.state))
    .map(row => `${row.channel} ${row.slug} ${row.state}`).sort()).toEqual(['production glowfen map-404', 'staging glowfen map-404']);
  expect((await audit(world({noIndex: 'template'}))).filter(row => MISSING.includes(row.state))).toMatchObject([{channel: 'production', slug: 'template', state: 'no-index'}]);
});
