// oxlint-disable-next-line import/no-nodejs-modules -- The census reads the pinned products' written sections and blobs.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { builtFolder } from '../src/test/game/builtFolder';

// WASM-HOST H13 (W5): the deletion check. v0 and v1 hosts leave the engine only when no pinned product still needs one.
// This reads every pin's written sections and Wasm blobs, and lists what would still run on ABI 0 or 1:
// 1. a program row (a `script` declaration with its v1 `bytes`, or a spawn script) that carries no `v2`, in any section,
//    unless its script is itself abi '2.0' (a direct v2 decision module needs no candidate beside it);
// 2. a `sim/scripts` decision row that is not abi '2.0';
// 3. an `actors/return-scripts` module row that is not abi 2 (a v1 witness the v1 host still admits);
// 4. a Wasm blob that exports `on_tick` (ABI 0), with the places that name it.
// KNOWN is the allowlist: each pin's exact lines today. It only shrinks: a port that lands and is re-pinned removes its
// lines, and a line that goes away unrecorded or appears new fails, so the list stays exact. Empty everywhere is the
// signal that the deletion can land.
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  'brasscap-mesa': [
    'ABI 0 module 24a4d4c12926 (shard.json, sim/client-scripts)',
    'ABI 0 module 67966ad7ae6f (shard.json, sim/sim)',
    'decision brasscap.wyrm.decision (sim/scripts) is ABI 1',
  ],
  'driftwood-isle': [
    'ABI 0 module 25121a861658 (shard.json)',
    'decision driftwood.barrels (sim/scripts) is ABI 1',
    'decision driftwood.captain.decision (sim/scripts) is ABI 1',
    'program driftwood.returns (actors/creatures) is ABI 1 with no v2',
    'return module driftwood.returns (actors/return-scripts) is ABI 1',
  ],
  'far-reach': ['decision far.roc.decision (sim/scripts) is ABI 1'],
  'nalati-grasslands': [
    'program nalati.qara-charge (actors/spawn-scripts) is ABI 1 with no v2',
    'return module nalati.kokpar (actors/return-scripts) is ABI 1',
    'return module nalati.weather (actors/return-scripts) is ABI 1',
    'return module practice.course (actors/return-scripts) is ABI 1',
  ],
  'nine-dragon-stack': ['return module practice.course (actors/return-scripts) is ABI 1'],
  'pine-hollow': [
    'ABI 0 module 4bca3aaa1d0e (shard.json)',
    'decision pine.king.decision (sim/scripts) is ABI 1',
    'program pine.elite.blackpaw (actors/spawn-scripts) is ABI 1 with no v2',
    'program pine.elite.ghost-stag (actors/spawn-scripts) is ABI 1 with no v2',
    'program pine.elite.imperial-bull (actors/spawn-scripts) is ABI 1 with no v2',
    'program pine.elite.ironhide (actors/spawn-scripts) is ABI 1 with no v2',
    'program pine.night (actors/spawn-scripts) is ABI 1 with no v2',
    'return module pine.ambient (actors/return-scripts) is ABI 1',
    'return module pine.contracts (actors/return-scripts) is ABI 1',
    'return module pine.life (actors/return-scripts) is ABI 1',
  ],
  'sunscar-dunes': ['decision sunscar.matriarch.decision (sim/scripts) is ABI 1', 'decision sunscar.skitterer.decision (sim/scripts) is ABI 1'],
  mossgate: [
    'ABI 0 module 6f38f7e46861 (shard.json, sim/sim)',
    'decision mossgate.gritmaw.decision (sim/scripts) is ABI 1',
    'decision mossgate.warden.decision (sim/scripts) is ABI 1',
  ],
  'mirror-salt': [
    'ABI 0 module c297e4aa9df2 (shard.json, sim/sim)',
    'decision mirror.brineking.decision (sim/scripts) is ABI 1',
    'decision mirror.colossus.decision (sim/scripts) is ABI 1',
  ],
  glowfen: ['ABI 0 module db2b75ede801 (shard.json, sim/sim)'],
};

const WASM_NAME = /^(?:blobs\/wasm\/)?([0-9a-f]{64})(?:\.wasm)?$/u;
const record = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** One product's findings: its written sections by name (the shardfile as `shard.json`) and its Wasm blobs' exports by hash. */
export function abiFindings(sections: ReadonlyMap<string, unknown>, blobs: ReadonlyMap<string, readonly string[]>): string[] {
  const lines = new Set<string>(), named = new Map<string, Set<string>>();
  for (const [section, document] of sections) {
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) { for (const item of value) walk(item); return; }
      if (typeof value === 'string') { const hash = WASM_NAME.exec(value)?.[1]; if (hash !== undefined) named.set(hash, (named.get(hash) ?? new Set()).add(section)); return; }
      if (!record(value)) return;
      const script = value['script'];
      if (record(script) && typeof script['module'] === 'string' && ('bytes' in value || section === 'actors/spawn-scripts') && value['v2'] === undefined && script['abi'] !== '2.0')
        lines.add(`program ${String(script['id'])} (${section}) is ABI 1 with no v2`);
      if (typeof value['module'] === 'string' && typeof value['id'] === 'string') {
        if (section === 'sim/scripts' && value['abi'] !== '2.0') lines.add(`decision ${value['id']} (sim/scripts) is ABI 1`);
        if (section === 'actors/return-scripts' && value['abi'] !== 2) lines.add(`return module ${value['id']} (actors/return-scripts) is ABI 1`);
      }
      for (const child of Object.values(value)) walk(child);
    };
    walk(document);
  }
  for (const [hash, exports] of blobs) if (exports.includes('on_tick'))
    lines.add(`ABI 0 module ${hash.slice(0, 12)} (${[...named.get(hash) ?? ['unreferenced']].sort().join(', ')})`);
  return [...lines].sort();
}

function files(directory: string): string[] {
  return readdirSync(directory).flatMap(name => { const path = join(directory, name); return statSync(path).isDirectory() ? files(path) : [path]; });
}
function readProduct(directory: string): { sections: Map<string, unknown>; blobs: Map<string, readonly string[]> } {
  const sections = new Map<string, unknown>([['shard.json', JSON.parse(readFileSync(join(directory, 'shard.json'), 'utf8')) as unknown]]);
  const root = join(directory, 'sections');
  if (existsSync(root)) for (const path of files(root)) if (path.endsWith('.json')) sections.set(path.slice(root.length + 1, -'.json'.length), JSON.parse(readFileSync(path, 'utf8')) as unknown);
  const blobs = new Map<string, readonly string[]>(), wasm = join(directory, 'blobs', 'wasm');
  if (existsSync(wasm)) for (const name of readdirSync(wasm)) {
    const hash = WASM_NAME.exec(name)?.[1]; if (hash === undefined) continue;
    blobs.set(hash, WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(join(wasm, name)))).map(row => row.name));
  }
  return { sections, blobs };
}

describe('each rule finds its row', () => {
  const script = { id: 'herd', module: `blobs/wasm/${'a'.repeat(64)}.wasm` };
  test('a v2 product has no finding', () => {
    expect(abiFindings(new Map<string, unknown>([['sim/scripts', [{ id: 'boss', module: script.module, abi: '2.0' }]], ['actors/return-scripts', [{ id: 'herd', module: script.module, abi: 2 }]],
      ['combat/rows', { slots: [{ program: { script, bytes: '', v2: {} } }] }], ['actors/spawn-scripts', [{ script, v2: {} }, { script: { ...script, abi: '2.0' } }]]]), new Map([['b'.repeat(64), ['ws_step']]]))).toEqual([]);
  });
  test('1: a program with no v2, in any section', () => {
    expect(abiFindings(new Map([['combat/rows', { slots: [{ program: { script, bytes: '' } }] }]]), new Map())).toEqual(['program herd (combat/rows) is ABI 1 with no v2']);
    expect(abiFindings(new Map([['actors/spawn-scripts', [{ script }]]]), new Map())).toEqual(['program herd (actors/spawn-scripts) is ABI 1 with no v2']);
  });
  test('2 and 3: v1 decision and return module rows', () => {
    expect(abiFindings(new Map<string, unknown>([['sim/scripts', [{ id: 'boss', module: script.module }]], ['actors/return-scripts', [{ id: 'herd', module: script.module, abi: 1 }]]]), new Map()))
      .toEqual(['decision boss (sim/scripts) is ABI 1', 'return module herd (actors/return-scripts) is ABI 1']);
  });
  test('4: an ABI 0 blob, with what names it', () => {
    expect(abiFindings(new Map([['shard.json', { sim: { scripts: ['c'.repeat(64)] } }]]), new Map([['c'.repeat(64), ['abi_version', 'on_tick']]])))
      .toEqual([`ABI 0 module ${'c'.repeat(12)} (shard.json)`]);
  });
});

const pins = (JSON.parse(readFileSync('test/pins/shardfiles.json', 'utf8')) as { shards: readonly { slug: string }[] }).shards.map(pin => pin.slug);
describe('script ABI census: every pin', () => {
  test('KNOWN names only pinned products', () => { expect(Object.keys(KNOWN).filter(slug => !pins.includes(slug))).toEqual([]); });
  for (const slug of pins) test(slug, () => {
    const directory = builtFolder(slug);
    if (!existsSync(join(directory, 'shard.json'))) throw new Error(`${slug} is pinned but not installed: pnpm pins`);
    const { sections, blobs } = readProduct(directory);
    expect(abiFindings(sections, blobs), `${slug}: ABI 0 or 1 still written (update KNOWN only as ports land)`).toEqual(KNOWN[slug] ?? []);
  });
});
