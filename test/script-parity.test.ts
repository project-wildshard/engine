// oxlint-disable-next-line import/no-nodejs-modules -- The room half boots the shipped product bytes and physics module.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import { refuseWrongScriptSides } from '../src/server/host/scriptSidesAtLoad';
import { prepareNativeRuntime } from '../src/server/host/headlessRuntime';
import { emptyShardfile } from '../src/shared/host/author';
import { SaveStore } from '../src/shared/engine/saves/store';
import { armScriptCensus, takeScriptCensus, type ScriptCensusLane } from '../src/shared/engine/script/scriptCensus';
import { builtFolder, runtimeAssets } from './fixtures/engine-lift/folder';

// WASM-HOST H23 (W18): the rope-bridge class for scripts. This boots every pin the way a cell does (`openCellWorld`, whole
// solids, no page), counts the guest modules the server instantiated (`scriptCensus.ts`) and fails when
// 1. a `sim` row of `sim/scripts` or `actors/spawn-scripts` has no server owner that instantiated it;
// 2. a server owner admitted a `view` module (a `view/modules` row, a `view` return row, or the view lane);
// 3. a page view program moves an object the page stands the player on (a collider owner in test/side-parity.page.json);
// 4. a `.page` return-program family that computes a gameplay number (a `sim` or `project` row of
//    `actors/return-scripts`, not a `view` one) has no `.native` twin the server instantiated.
// A shard with an open gap lists each exact line under KNOWN with the row that owns it, so CI stays green while the row is
// open and goes red when the gap changes or closes unrecorded.
const KNOWN: Readonly<Record<string, { readonly row: string; readonly lines: readonly string[] }>> = {
  'nalati-grasslands': { row: 'H13 ports or re-declares practice.course.projection, a cosmetic page-only projection the '
    + 'server need not run (shard-format script-sides.ts); from r13 no server owner admits a view module', lines: [
    'page program practice.course.projection has no .native twin on the server',
  ] },
  'nine-dragon-stack': { row: 'H13 ports or re-declares practice.course, a cosmetic sim row only the page runs', lines: ['page program practice.course has no .native twin on the server'] },
};
/** Rows whose server owner instantiates them on a world event a booted cell has not reached, by the owner that does. A row
 *  listed here that the boot does instantiate fails too: the list stays exact. */
const LAZY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'nalati-grasslands': { 'nalati.qara-charge': 'boss/captainNative.ts: the captain\'s fight, when the patrol spawns him' },
  'pine-hollow': { 'pine.king.decision': 'boss/roaming.ts through borrowedDecisions.ts: bound when the roaming king spawns' },
};

const pins = (JSON.parse(readFileSync('test/pins/shardfiles.json', 'utf8')) as { shards: readonly { slug: string }[] }).shards.map(pin => pin.slug);
const page = JSON.parse(readFileSync('test/side-parity.page.json', 'utf8')) as { shards: Record<string, readonly { readonly owner: string | null; readonly sensor: boolean }[]> };
const HASH = /([0-9a-f]{64})/u;

interface ScriptRow { readonly section: string; readonly id: string; readonly side: string; readonly lane?: string; readonly hash: string }
interface ViewProgram { readonly id: string; readonly targets: readonly string[] }
export interface ParityInput {
  readonly rows: readonly ScriptRow[];
  readonly census: ReadonlyMap<string, ReadonlySet<ScriptCensusLane>>;
  readonly views: readonly ViewProgram[];
  /** the page's solid collider owners, or null when the shard has no page record */
  readonly solids: ReadonlySet<string> | null;
}

const ran = (input: ParityInput, hash: string): boolean => [...input.census.get(hash) ?? []].some(lane => lane !== 'view');
const touches = (owner: string, target: string): boolean => owner === target || owner === `piece.${target}` || owner.startsWith(`${target}.`) || owner.startsWith(`${target}@`);
/** Every rule's finding lines for one booted product. */
export function parityFindings(input: ParityInput): string[] {
  const lines: string[] = [];
  for (const row of input.rows) {
    // a view row (a page-only projection) is never gameplay, whatever its lane: the server drops it at load
    const gameplay = row.side !== 'view' && (row.lane === undefined ? row.side === 'sim' : row.lane === 'sim' || row.lane === 'project');
    if (!gameplay || ran(input, row.hash)) continue;
    if (row.section === 'actors/return-scripts') lines.push(`page program ${row.id} has no .native twin on the server`);
    else lines.push(`sim script ${row.id} (${row.section}) has no server owner`);
  }
  const views = new Set(input.rows.filter(row => row.side === 'view' || row.lane === 'view').map(row => row.hash));
  for (const [hash, lanes] of input.census) if (lanes.has('view') || views.has(hash)) {
    const row = input.rows.find(candidate => candidate.hash === hash);
    lines.push(`server admitted view module ${row?.id ?? hash.slice(0, 12)}`);
  }
  for (const view of input.views) for (const target of view.targets) {
    if (input.solids === null) { lines.push(`view program ${view.id} moves ${target}, and the shard has no page collider record`); continue; }
    if ([...input.solids].some(owner => touches(owner, target))) lines.push(`view program ${view.id} moves ${target}, which the page stands players on`);
  }
  return [...new Set(lines)].sort();
}

type Product = Awaited<ReturnType<typeof loadHeadlessFolder>>;
function scriptRows(product: Product): ScriptRow[] {
  const section = (name: string): unknown => product.has(name as never) ? product.section(name as never) : undefined;
  const out: ScriptRow[] = [];
  const add = (name: string, row: unknown): void => {
    if (typeof row !== 'object' || row === null) return;
    const value = row as Record<string, unknown>, module = value['module'], hash = typeof module === 'string' ? HASH.exec(module)?.[1] : undefined;
    if (hash !== undefined) out.push({ section: name, id: String(value['id']), side: String(value['side']), ...(typeof value['lane'] === 'string' ? { lane: value['lane'] } : {}), hash });
  };
  for (const name of ['sim/scripts', 'actors/return-scripts', 'view/modules']) for (const row of (section(name) as unknown[] | undefined) ?? []) add(name, row);
  for (const row of (section('actors/spawn-scripts') as unknown[] | undefined) ?? []) add('actors/spawn-scripts', (row as { script?: unknown }).script);
  return out;
}
function viewPrograms(product: Product): ViewProgram[] {
  const plan = product.has('client/plan' as never) ? product.section('client/plan' as never) as { features?: readonly { kind?: string; id?: string; rows?: { transforms?: readonly { object?: unknown }[] } }[] } : {};
  return (plan.features ?? []).filter(row => row.kind === 'view.program').map(row => ({ id: String(row.id),
    targets: [...new Set((row.rows?.transforms ?? []).flatMap(transform => typeof transform.object === 'string' ? [transform.object] : []))] }));
}

const lane = (hash: string, ...lanes: ScriptCensusLane[]): [string, ReadonlySet<ScriptCensusLane>] => [hash, new Set(lanes)];
const row = (section: string, id: string, side: string, hash: string, extra: { lane?: string } = {}): ScriptRow => ({ section, id, side, hash, ...extra });
describe('each rule goes red on its fixture', () => {
  const clean: ParityInput = { rows: [row('sim/scripts', 'boss', 'sim', 'a'), row('actors/return-scripts', 'herd', 'sim', 'b'), row('view/modules', 'sway', 'view', 'c', { lane: 'view' })],
    census: new Map([lane('a', 'v1'), lane('b', 'v1')]), views: [{ id: 'sway', targets: ['lamp'] }], solids: new Set(['bridge', 'deck@pier']) };
  test('the clean fixture has no finding', () => { expect(parityFindings(clean)).toEqual([]); });
  test('1: a sim row no server owner ran', () => {
    expect(parityFindings({ ...clean, census: new Map([lane('b', 'v1')]) })).toEqual(['sim script boss (sim/scripts) has no server owner']);
  });
  test('2: a server owner that admitted a view module', () => {
    expect(parityFindings({ ...clean, census: new Map([lane('a', 'v1'), lane('b', 'v1'), lane('c', 'view')]) })).toEqual(['server admitted view module sway']);
    expect(parityFindings({ ...clean, census: new Map([lane('a', 'v1'), lane('b', 'v1'), lane('d', 'view')]) })).toEqual(['server admitted view module d']);
  });
  test('3: a view program that moves a body the page stands players on', () => {
    expect(parityFindings({ ...clean, views: [{ id: 'sway', targets: ['deck'] }] })).toEqual(['view program sway moves deck, which the page stands players on']);
    expect(parityFindings({ ...clean, solids: null })).toEqual(['view program sway moves lamp, and the shard has no page collider record']);
  });
  test('4: a gameplay page program with no .native twin', () => {
    expect(parityFindings({ ...clean, census: new Map([lane('a', 'v1')]) })).toEqual(['page program herd has no .native twin on the server']);
    const projected = row('actors/return-scripts', 'mounts', 'sim', 'e', { lane: 'project' });
    expect(parityFindings({ ...clean, rows: [...clean.rows, projected] })).toEqual(['page program mounts has no .native twin on the server']);
    const page = row('actors/return-scripts', 'ambient', 'view', 'f', { lane: 'project' });
    expect(parityFindings({ ...clean, rows: [...clean.rows, page] })).toEqual([]);
  });
});

test('a cell refuses a product that fails SS7', async () => {
  const sections = new Map<string, unknown>([['sim/scripts', [{ id: 'sway', side: 'view', module: 'blobs/wasm/00.wasm' }]]]);
  // the cell's load path: refused before its runtime plan reads a row
  const shard = emptyShardfile({ slug: 'made-up', name: 'Made up', author: 'Test', seed: 1, revision: 1 });
  await expect(prepareNativeRuntime({ shard, sections, assets: new Map(), rapier: await loadRapier(readFileSync('public/assets/physics/rapier.wasm')) }))
    .rejects.toThrow('Script side refused at load: view script sway is in sim/scripts');
  await expect(refuseWrongScriptSides(sections, { slug: 'made-up', sourceHash: '0'.repeat(64) })).rejects.toThrow('Script side refused at load: view script sway is in sim/scripts');
  await expect(refuseWrongScriptSides(new Map([['sim/scripts', []]]), { slug: 'made-up', sourceHash: '0'.repeat(64) })).resolves.toBeUndefined();
});

// WASM-HOST H18 (W18): the server runs no view module. Slot heights and the Titan's pose come from sim reads (project
// modules); nothing under src/server binds a view lane, so rule 2 can only ever find a module some shared owner admitted.
test('the server tree binds no view lane', () => {
  const found: string[] = [];
  for (const name of readdirSync('src/server', { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue;
    for (const line of readFileSync(`src/server/${name}`, 'utf8').split('\n')) {
      const binds = /^import (?!type )[^;]*from '[^']*script\/view(?:Program|Lane)'/u.test(line) || /admitScriptV2\([^)]*lane: *'view'/u.test(line);
      if (binds) found.push(`${name}: ${line.trim()}`);
    }
  }
  expect(found).toEqual([]);
});

describe('script parity: every pin booted as a cell', { concurrent: false }, () => {
  for (const slug of pins) test(slug, async () => {
    const directory = builtFolder(slug);
    if (!existsSync(directory)) throw new Error(`${slug} is pinned but not installed: pnpm pins`);
    const product = await loadHeadlessFolder(directory), rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
    armScriptCensus();
    let census: ReturnType<typeof takeScriptCensus>;
    const world = await openCellWorld({ instance: slug }, { shard: product.shardfile, product, assets: runtimeAssets(product, directory), rapier }, undefined,
      { saves: new SaveStore({ local: null, session: null }), lone: true, wholeSolids: true, pageless: true });
    try { for (let i = 0; i < 60; i++) world.step([]); } finally { census = takeScriptCensus(); world.dispose(); }
    const solids = page.shards[slug], rows = scriptRows(product), lazy = LAZY[slug] ?? {};
    expect(rows.filter(row => lazy[row.id] !== undefined && census.has(row.hash)).map(row => row.id), `${slug}: a lazy row the boot ran`).toEqual([]);
    const findings = parityFindings({ rows: rows.filter(row => lazy[row.id] === undefined), census, views: viewPrograms(product),
      solids: solids === undefined ? null : new Set(solids.flatMap(entry => entry.owner === null || entry.sensor ? [] : [entry.owner])) });
    expect(findings, `${slug}: script parity`).toEqual(KNOWN[slug]?.lines ?? []);
    expect(Object.keys(lazy).filter(id => !rows.some(row => row.id === id)), `${slug}: a lazy row the product no longer has`).toEqual([]);
  }, 180_000);
});
