// @vitest-environment happy-dom
// SHARD-AUTHORING SA48: a shard the API placed after this page was built enters from the cook. SA46 cards it from the API's catalogue;
// RETIRE-PACKS-BUCKET RP4 (D1): this page reads its index in wildshard-cooked, keyed by the page's zone table's cook and the shard
// version the signed placement names (`cookedZones.ts`), and each manifest and file its objects map, never the packs bucket's
// `index/<build>/<hash>.json`. Its header is admitted by the cook's verdict under this page's own validator. Anything else leaves the
// slug out, as SA46 does; a page with no zone table (the dev server, a test build) has no cook to key it by and enters none.
// oxlint-disable-next-line import/no-nodejs-modules -- It signs as the API does, and hashes as the cook does.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { installCatalogue, installedCatalogue } from '../src/shared/game/grid/catalogueSlot';
import { learnPlacedCells } from '../src/client/game/grid/placedCells';
import type { RoomsHints } from '../src/client/game/grid/roomsRevision';
import { clearPlacedSpawns, devCookedMap, placedSpawn } from '../src/client/game/boot/placedSpawn';
import { clearCookedObjects, cookedObjectURL } from '@wildshard/engine/boot/contentBase';
import { installTitleManifests, titleManifests, type TitleManifest } from '../src/client/game/shard/titleList';
import { cookReceipt } from '../src/cook/game/cookJob';
import { readZoneTable, ZONE_TABLE_ELEMENT_ID } from '../src/shared/game/grid/zoneTable';
import { cookedIndexKey } from '../src/shared/game/shardfile/cookedPackPaths';
import { catalogueBeforePlacements } from './fixtures/catalogue-before-placements';

const SLUG = 'new-author-shard', HASH = 'a'.repeat(64), VALIDATOR = 'f'.repeat(64), VERSION = '0.2.0';
const ORIGIN = 'https://cooked.example/', COOK = { cookVersion: '1.37.0', cookHash: 'c'.repeat(64) };
const REF = { slug: SLUG, shardVersion: VERSION, ...COOK }, KEY = cookedIndexKey(REF);
test('a dev map stamp serves the two cook sizes for the local shard', () => {
  expect(devCookedMap(SLUG, 'full', SLUG)).toBe(`/shardfiles/${SLUG}/cooked-map-v1.png`);
  expect(devCookedMap(`_${SLUG}`, 'cell', SLUG)).toBe(`/shardfiles/${SLUG}/cooked-map-v1-cell.png`);
  expect(devCookedMap(SLUG, 'cell', undefined)).toBeUndefined();
  expect(devCookedMap(SLUG, 'cell', 'another-shard')).toBeUndefined();
});
const URL_AT = 'https://releases.wildshard.io/staging-placements.json', API = 'https://api.example';
const ENTRY_AT = `${API}/api/catalogue/shards/${SLUG}`;
const key = generateKeyPairSync('ed25519'), publicKey = key.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
const placement = (cells: readonly unknown[]): string => {
  const body = JSON.stringify({ kind: 'placement', channel: 'staging', serial: 1, cells });
  return JSON.stringify({ body, signature: sign(null, Buffer.from(body), key.privateKey).toString('hex') });
};
const CELL = { instance: SLUG, slug: SLUG, cell: [1, 3], hash: HASH, shardVersion: VERSION };
// the page's zone table: the baked zones' cook, read from the cooked store at ORIGIN
const TABLE = readZoneTable({ version: 1, from: { channel: 'staging', serial: 129, engineBuild: 'b'.repeat(40) }, ...COOK, origin: ORIGIN,
  zones: [{ slug: 'driftwood-isle', shardVersion: '0.3.1', index: cookedIndexKey({ ...COOK, slug: 'driftwood-isle', shardVersion: '0.3.1' }) }] });

// the cooked store: four manifests (entry and whole, phone and desktop), the header, programs and the index that maps them
const common = (name: string): string => `shards/${SLUG}/common/${name.repeat(64).slice(0, 64)}.json`;
const HEADER = `shardfiles/${SLUG}/shard.json`;
const manifest = (tier: 'phone' | 'desktop', set: 'entry' | 'whole'): string => JSON.stringify({ version: 1, shard: SLUG, tier, flow: 'client', totalBytes: set === 'entry' ? 12 : 17,
  files: [{ url: `/${HEADER}`, bytes: 12, hash: 'c'.repeat(64) }, ...set === 'whole' ? [{ url: `/shardfiles/${SLUG}/ground.bin`, bytes: 5, hash: 'd'.repeat(64) }] : []] });
const NAMES = { 'entry-phone': '1', 'entry-desktop': '2', 'whole-phone': '3', 'whole-desktop': '4' } as const;
const ROWS = (['phone', 'desktop'] as const).flatMap(tier => (['entry', 'whole'] as const).map(set => ({
  url: `/assets/spawn/${SLUG}-${set}-${tier}-${NAMES[`${set}-${tier}`].repeat(16)}.json`, tier, set, files: set === 'entry' ? 1 : 2, totalBytes: set === 'entry' ? 12 : 17, wireBytes: 0,
  body: manifest(tier, set), key: common(NAMES[`${set}-${tier}`]) })));
const VERDICT = { revision: VALIDATOR, sourceHash: 'e'.repeat(64), indexHash: 'c'.repeat(64), residentBytes: 4096, postCost: { passes: 0, instructions: 0, inputs: { colour: false, depth: false, normal: false } },
  worst: { playing: 1, loading: 1, accounted: 1, location: [0, 0] } };
const IMAGE = (n: string): string => `shardfiles/${SLUG}/blobs/image/${n.repeat(64)}.jpg`;
const IMAGE_KEY = (n: string): string => `shards/${SLUG}/common/${n.repeat(64)}.jpg`;
const OBJECTS: Record<string, string> = { ...Object.fromEntries(ROWS.map(row => [row.url.slice(1), row.key])), [HEADER]: common('5'), [`programs/${SLUG}.json`]: common('6') };
const HERO_OBJECTS: Record<string, string> = { ...OBJECTS, [`shardfiles/${SLUG}/discovery.json`]: common('7'), [IMAGE('1')]: IMAGE_KEY('1'), [IMAGE('2')]: IMAGE_KEY('2'), [IMAGE('3')]: IMAGE_KEY('3') };
const INDEX = { version: 2, ...REF, hash: HASH, header: HEADER, manifests: ROWS.map(({ body: _body, key: _key, ...row }) => row), objects: OBJECTS, verdict: VERDICT };
const HEROED = { ...INDEX, objects: HERO_OBJECTS };
const HERO = { thumb: `/${IMAGE('1')}`, portrait: `/${IMAGE('2')}`, landscape: `/${IMAGE('3')}` };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The placement file, the API's entry and the cooked store; `index` and `body` stand in for what the store holds, `discovery` for
 *  the upload's discovery document (HG4). */
function store(index: () => Response = () => json(INDEX), body: (row: typeof ROWS[number]) => string = row => row.body, cells: readonly unknown[] = [CELL],
  discovery: () => Response = () => json({ version: 1, slug: SLUG, data: { card: HERO } })): typeof fetch & { readonly asked: string[] } {
  const asked: string[] = [];
  const answer = function (this: unknown, url: string | URL | Request): Promise<Response> {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    const at = url instanceof Request ? url.url : String(url);
    asked.push(at);
    if (at === URL_AT) return Promise.resolve(new Response(placement(cells)));
    if (at === ENTRY_AT) return Promise.resolve(json({ slug: SLUG, name: 'Glass Orchard' }));
    if (at === `${ORIGIN}${KEY}`) return Promise.resolve(index());
    if (at === `${ORIGIN}${common('7')}`) return Promise.resolve(discovery());
    const row = ROWS.find(item => `${ORIGIN}${item.key}` === at);
    return Promise.resolve(row === undefined ? new Response('', { status: 404 }) : new Response(body(row)));
  };
  return Object.assign(answer, { asked }) as typeof fetch & { readonly asked: string[] };
}
const PIN = catalogueBeforePlacements;
const TITLE: readonly TitleManifest[] = [{ slug: 'driftwood-isle', name: 'Driftwood Isle', biome: '', status: 'live', card: { thumb: '/t.jpg', portrait: '/p.jpg', landscape: '/l.jpg' } }];
const verdicts = (): unknown[] => Reflect.get(globalThis, '__WS_SHARDFILE_VERDICTS__') as unknown[];
const gridSlugs = (): readonly string[] => (installedCatalogue()?.grid.cells ?? []).map(cell => cell.slug);
const learn = (read: typeof fetch): ReturnType<typeof learnPlacedCells> => learnPlacedCells(URL_AT, { fetch: read, publicKey, api: API });
const page = (table = true): void => {
  document.body.innerHTML = `<script type="application/json" id="boot-module-files">${JSON.stringify({ spawnManifests: { client: {}, grid: { '000': {} }, cacheName: 'ws-test' } })}</script>`
    + (table ? `<script type="application/json" id="${ZONE_TABLE_ELEMENT_ID}">${JSON.stringify(TABLE)}</script>` : '');
};

beforeEach(() => {
  installCatalogue(PIN); installTitleManifests(TITLE); clearPlacedSpawns();
  Object.assign(globalThis, { __WS_BUILD_ID__: 'b1', __WS_SHARDFILE_VALIDATOR__: VALIDATOR, __WS_SHARDFILE_VERDICTS__: [{ path: '/shardfiles/driftwood-isle/shard.json' }] });
  page();
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, Symbol.for('game.catalogue'));
  for (const name of ['__WS_BUILD_ID__', '__WS_SHARDFILE_VALIDATOR__', '__WS_SHARDFILE_VERDICTS__']) Reflect.deleteProperty(globalThis, name);
  clearPlacedSpawns(); clearCookedObjects();
});

test('SA48, RL10 and RP4: a carded slug takes signed placement from releases and its content from wildshard-cooked, never packs', async () => {
  const fetch = store(), read = await learn(fetch);
  expect(read).toMatchObject({ added: [{ instance: SLUG, slug: SLUG, cell: [1, 3] }], left: [], carded: [SLUG] });
  expect(gridSlugs()).toContain(SLUG);
  expect(fetch.asked.filter(at => at.startsWith('https://releases.wildshard.io/'))).toEqual([URL_AT]);
  expect(fetch.asked.filter(at => /packs\.wildshard\.io|\/index\/|\/loose\//u.test(at))).toEqual([]);
  // the index at the table's cook and the placement's shard version; each manifest once, where the index maps it
  expect(fetch.asked.filter(at => at === `${ORIGIN}${KEY}`)).toHaveLength(1);
  expect(fetch.asked.filter(at => at.includes(`/shards/${SLUG}/common/`)).sort()).toEqual(ROWS.map(row => `${ORIGIN}${row.key}`).sort());
  const spawn = placedSpawn(SLUG);
  expect(spawn).toMatchObject({ slug: SLUG, programs: true });
  expect(spawn?.entry.phone).toEqual({ url: ROWS[0]?.url, bytes: ROWS[0]?.body.length, totalBytes: 12, files: 1, wireBytes: 0 });
  expect(spawn?.whole.desktop).toMatchObject({ url: ROWS[3]?.url, totalBytes: 17, files: 2 });
  expect(placedSpawn(`_${SLUG}`), 'a grid slug finds its product').toBe(spawn);
  // the page's paths read where the cook stored them
  expect(cookedObjectURL(`/${HEADER}`)).toBe(`${ORIGIN}${common('5')}`);
  // the build's verdicts gain the cook's, at the header's path, under this page's validator
  expect(verdicts()).toEqual([{ path: '/shardfiles/driftwood-isle/shard.json' }, { ...VERDICT, path: `/${HEADER}` }]);
});

test('SA48, RP4: no hash, no shard version, no index yet, junk, another cook\'s, version\'s or upload\'s index, another validator or a manifest that is not its row leaves the slug out', async () => {
  const { hash: _hash, ...unhashed } = CELL, { shardVersion: _version, ...unversioned } = CELL;
  for (const [why, fetch] of [
    ['a cell from before SA47 (no hash)', store(undefined, undefined, [unhashed])],
    ['a cell with no shard version', store(undefined, undefined, [unversioned])],
    ['not cooked yet (404)', store(() => json({ error: 'no' }, 404))],
    ['not json', store(() => new Response('<html>'))],
    ['another cook\'s index', store(() => json({ ...INDEX, cookVersion: '1.36.0' }))],
    ['another shard version\'s index', store(() => json({ ...INDEX, shardVersion: '0.1.9' }))],
    ['another upload\'s index', store(() => json({ ...INDEX, hash: 'b'.repeat(64) }))],
    ['another validator', store(() => json({ ...INDEX, verdict: { ...VERDICT, revision: '0'.repeat(64) } }))],
    ['a cook with no verdict', store(() => json({ ...INDEX, verdict: undefined }))],
    ['an object outside its zone', store(() => json({ ...INDEX, objects: { ...OBJECTS, [HEADER]: 'shards/driftwood-isle/common/x.json' } }))],
    ['a manifest that is not its row', store(undefined, row => row.body.replace('"totalBytes":17', '"totalBytes":18'))],
    ['a manifest of another shard', store(undefined, row => row.body.replaceAll(SLUG, 'driftwood-isle'))],
    ['a missing manifest', store(undefined, () => { throw new TypeError('Failed to fetch'); })],
  ] as const) {
    installCatalogue(PIN); installTitleManifests(TITLE); clearPlacedSpawns(); clearCookedObjects();
    const read = await learn(fetch);
    expect(read, why).toMatchObject({ added: [], carded: [], left: [expect.stringContaining('not in this build')] });
    expect(gridSlugs(), why).toHaveLength(22);
    expect(placedSpawn(SLUG), why).toBeUndefined();
    expect(verdicts(), why).toHaveLength(1);
  }
});

test('RP4: a page with no zone table has no cook to key a placed slug by, and enters none', async () => {
  page(false);
  const fetch = store(), read = await learn(fetch);
  expect(read).toMatchObject({ added: [], carded: [] });
  expect(placedSpawn(SLUG)).toBeUndefined();
  expect(fetch.asked.filter(at => at !== URL_AT && at !== ENTRY_AT)).toEqual([]);
});

test('HERO-GATE HG4: a placed card wears the hero its upload carried, where the cook stored it', async () => {
  const read = await learn(store(() => json(HEROED)));
  expect(read).toMatchObject({ carded: [SLUG] });
  const row = titleManifests().find(item => item.slug === SLUG);
  expect(row?.card).toEqual({ thumb: `${ORIGIN}${IMAGE_KEY('1')}`, portrait: `${ORIGIN}${IMAGE_KEY('2')}`, landscape: `${ORIGIN}${IMAGE_KEY('3')}` });
  expect(row?.status, 'a player\'s card').toBe('live');
});

test('HERO-GATE HG4: a placed slug with no hero keeps its cell, its card Developer only', async () => {
  const data = 'data:image/svg+xml,%3Csvg%2F%3E';
  const { [IMAGE('3')]: _third, ...twoImages } = HERO_OBJECTS;
  for (const [why, fetch] of [
    ['no discovery in the cook\'s objects', store()],
    ['the generated card', store(() => json(HEROED), undefined, undefined, () => json({ data: { card: { thumb: data, portrait: data, landscape: data } } }))],
    ['an image the cook did not store', store(() => json({ ...HEROED, objects: twoImages }))],
    ['another shard\'s image', store(() => json(HEROED), undefined, undefined, () => json({ data: { card: { ...HERO, thumb: '/shardfiles/driftwood-isle/blobs/image/' + '1'.repeat(64) + '.jpg' } } }))],
    ['no discovery document (404)', store(() => json(HEROED), undefined, undefined, () => json({ error: 'no' }, 404))],
    ['junk', store(() => json(HEROED), undefined, undefined, () => new Response('<html>'))],
  ] as const) {
    installCatalogue(PIN); installTitleManifests(TITLE); clearPlacedSpawns(); clearCookedObjects();
    const read = await learn(fetch);
    expect(read, why).toMatchObject({ carded: [SLUG] });
    expect(gridSlugs(), why).toContain(SLUG);
    expect(placedSpawn(SLUG), why).toBeDefined();
    expect(titleManifests().find(item => item.slug === SLUG)?.status, why).toBe('hidden');
  }
});

// Incident 2026-12-10: every baked zone uploaded after v0.1.138's cut sat on the updating card for good, on staging and production.
// The rooms ran the upload, the signed placement file names only the cells the baked grid lacks, so the page had no shard version to
// key the upload's cooked index by and marked the zone behind. Its version now comes from the API's catalogue entry.
test('incident 2026-12-10: a baked slug uploaded after the cut follows its rooms, its version from the API\'s catalogue entry', async () => {
  const OLD = 'b'.repeat(64);
  const baked = { ...PIN, shards: [...(PIN.shards ?? []), { ...(PIN.shards ?? [])[0], slug: SLUG, revision: 1, hash: OLD }] } as typeof PIN;
  const hints = (): RoomsHints => ({ read: () => ({ revisions: { [SLUG]: HASH }, reloaded: {} }), write: () => undefined });
  const entry = (pointers: Record<string, unknown>): typeof fetch => {
    const inner = store(undefined, undefined, []);
    const answer = (url: string | URL | Request): Promise<Response> => String(url) === ENTRY_AT
      ? Promise.resolve(json({ slug: SLUG, name: 'Glass Orchard', ...pointers })) : inner(url);
    return Object.assign(answer, { asked: inner.asked }) as typeof fetch;
  };
  for (const [why, pointers, followed] of [
    ['production\'s pointer names the rooms\' upload', { live: { hash: HASH, shardVersion: VERSION }, preview: { hash: OLD, shardVersion: '0.1.0' } }, true],
    ['staging\'s pointer names it', { live: null, preview: { hash: HASH, shardVersion: VERSION } }, true],
    ['no pointer names it', { live: { hash: OLD, shardVersion: '0.1.0' } }, false],
    ['an entry with no pointers', {}, false],
  ] as const) {
    installCatalogue(baked); installTitleManifests(TITLE); clearPlacedSpawns(); clearCookedObjects();
    const read = await learnPlacedCells(URL_AT, { fetch: entry(pointers), publicKey, api: API, hints: hints(), keep: { read: () => Promise.resolve(null), write: () => Promise.resolve() } });
    expect(read, why).toMatchObject(followed ? { followed: [SLUG], behind: [] } : { followed: [], behind: [SLUG] });
    expect(placedSpawn(SLUG) !== undefined, why).toBe(followed);
  }
});

test('SA48: a page with no validator (the dev server) asks for no verdict and adds none', async () => {
  for (const name of ['__WS_SHARDFILE_VALIDATOR__', '__WS_SHARDFILE_VERDICTS__']) Reflect.deleteProperty(globalThis, name);
  const read = await learn(store(() => json({ ...INDEX, verdict: undefined })));
  expect(read).toMatchObject({ carded: [SLUG] });
  expect(placedSpawn(SLUG)).toMatchObject({ slug: SLUG });
});

test('SA48: the cook\'s receipt is the validated product\'s, held as a build holds its own', () => {
  const header = new TextEncoder().encode(JSON.stringify({ build: { sourceHash: 'e'.repeat(64) } })), indexHash = createHash('sha256').update(header).digest('hex');
  const receipt = { revision: '1'.repeat(64), sourceHash: 'e'.repeat(64), indexHash, residentBytes: 4096, postCost: VERDICT.postCost, worst: VERDICT.worst };
  const files = (row: unknown): Map<string, Uint8Array> => new Map([['shard.json', header], ['validation.json', new TextEncoder().encode(JSON.stringify(row))]]);
  // the worker stamps its own revision: the author's tools' is not the page's question
  expect(cookReceipt(files(receipt))).toEqual({ sourceHash: 'e'.repeat(64), indexHash, residentBytes: 4096, postCost: VERDICT.postCost, worst: VERDICT.worst });
  expect(cookReceipt(files({ ...receipt, indexHash: 'c'.repeat(64) })), 'another header').toBeUndefined();
  expect(cookReceipt(files({ ...receipt, sourceHash: 'd'.repeat(64) })), 'another source').toBeUndefined();
  expect(cookReceipt(files({ ...receipt, residentBytes: 0 })), 'no residency').toBeUndefined();
  expect(cookReceipt(files({ ...receipt, postCost: undefined })), 'no post cost').toBeUndefined();
  expect(cookReceipt(new Map([['shard.json', header]])), 'no receipt').toBeUndefined();
});
