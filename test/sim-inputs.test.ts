// WASM-HOST H17 (W13, R2-12): nothing client-only feeds the sim. Wall clock, frame or display state, the device, the page
// and `Math.random` never reach a sim binding or sim projection. This reads every sim-lane script host
// (src/server/engine/script, src/shared/engine/script but the view lane), the source files they import, and every file
// that imports one of them (the sim callers), and fails on a client-only read or a value import of a client-only module.
// A file that must read one says why under ALLOWED, and the list stays exact.
// oxlint-disable-next-line import/no-nodejs-modules -- The check reads the source tree.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The check resolves import paths.
import { dirname, join, normalize } from 'node:path';
import { expect, test } from 'vitest';

const CLIENT_ONLY: readonly (readonly [string, RegExp])[] = [
  ['wall clock', /\b(?:performance\.now|Date\.now)\(|\bnew Date\(/u],
  ['Math.random', /\bMath\.random\(/u],
  ['frame or display', /\b(?:requestAnimationFrame|devicePixelRatio|matchMedia)\b|\bscreen\.(?:width|height|orientation)\b/u],
  ['device', /\bnavigator\./u],
  ['page', /\b(?:document|window|localStorage|sessionStorage)\./u],
];
/** Client-only modules a sim caller may not import a value from: the renderer, the camera, display settings and tiers, and
 *  Debug or Developer rows. */
const CLIENT_MODULES = /(?:^|\/)(?:render|camera|graphics|settings|tier|lowPower|developer|debug)(?:\/|$|[A-Z.])/iu;
/** Exact: each a file and the label it may read, with the reason. */
const ALLOWED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'src/shared/engine/script/scriptClock.ts': { 'wall clock': 'the host script-time meter (H21); no guest or sim reads it' },
  'src/shared/engine/core/clock.ts': { 'wall clock': '`diagnosticNow`, a diagnostic stamp; no guest or sim reads it' },
};
/** Exact: files that import a script host but run no guest, so they are not sim callers, and why. */
const NOT_CALLERS: Readonly<Record<string, string>> = {
  'src/client/app/entry.ts': 'the page boot: it imports moduleV2 only to reserve script memory (prepareScriptMemoryBank)',
  'src/client/engine/debug/probe.ts': 'the Developer probe: it reads the script memory bank census (fixedMemoryCensus)',
  'src/client/game/shardfile/clientWorker.ts': 'the page frame meter: it imports scriptClock only to sample script time per frame (ScriptSamples, H14)',
  'src/client/game/shardfile/clientLibrary.ts': 'the library memory claim: it imports numericModuleV2 only to size a v2 module (numericModuleIsV2)',
};

/** The sim-lane hosts: every script host file but the view lane and the meters. */
const isHost = (path: string): boolean => /^src\/(?:server|shared)\/engine\/script\/[A-Za-z0-9]+\.ts$/u.test(path) && !/view/iu.test(path) && !/\.test\.ts$/u.test(path);
const VALUE_IMPORT = /^import\s+(?!type\b)[^'";]*?from\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gmu;
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:])\/\/.*$/gmu, '$1');

/** The findings for a source tree given as path → text, `exports` the engine package's export map. */
export function simInputFindings(files: ReadonlyMap<string, string>, exports: Readonly<Record<string, string>>): string[] {
  const resolve = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith('.')) base = normalize(join(dirname(from), spec));
    else if (spec.startsWith('@wildshard/engine/')) { const target = exports[`./${spec.slice('@wildshard/engine/'.length)}`]; if (target === undefined) return null; base = normalize(target); }
    else return null;
    for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) if (files.has(candidate)) return candidate;
    return null;
  };
  const imports = new Map<string, string[]>();
  for (const [path, text] of files) imports.set(path, [...strip(text).matchAll(VALUE_IMPORT)].map(match => match[1] ?? match[2] ?? match[3] ?? ''));
  const hosts = [...files.keys()].filter(isHost), scan = new Set<string>(), queue = [...hosts];
  while (queue.length > 0) {
    const path = queue.pop() ?? ''; if (scan.has(path)) continue; scan.add(path);
    for (const spec of imports.get(path) ?? []) { const next = resolve(path, spec); if (next !== null) queue.push(next); }
  }
  const hostSet = new Set(hosts);
  for (const [path, specs] of imports) if (!/\.test\.ts$/u.test(path) && NOT_CALLERS[path] === undefined && specs.some(spec => { const next = resolve(path, spec); return next !== null && hostSet.has(next); })) scan.add(path);
  const lines: string[] = [];
  for (const path of [...scan].sort()) {
    const text = strip(files.get(path) ?? ''), allowed = ALLOWED[path] ?? {};
    for (const [label, pattern] of CLIENT_ONLY) if (pattern.test(text) && allowed[label] === undefined) lines.push(`${path} reads a client-only value (${label})`);
    for (const spec of imports.get(path) ?? []) if (CLIENT_MODULES.test(spec) && (spec.includes('/client/') || spec.startsWith('@wildshard/engine/') || spec.startsWith('.')))
      lines.push(`${path} imports client-only ${spec}`);
  }
  return lines;
}

function sourceTree(): Map<string, string> {
  const files = new Map<string, string>(), walk = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      const path = `${directory}/${name}`;
      if (statSync(path).isDirectory()) walk(path); else if (/\.(?:ts|mts)$/u.test(name) && !name.endsWith('.d.ts')) files.set(path, readFileSync(path, 'utf8'));
    }
  };
  walk('src'); return files;
}
const exportMap = (): Record<string, string> => Object.fromEntries(Object.entries((JSON.parse(readFileSync('package.json', 'utf8')) as { exports: Record<string, unknown> }).exports)
  .flatMap(([key, value]) => typeof value === 'string' ? [[key, value.replace(/^\.\//u, '')]] : []));

test('no sim-lane script host or sim caller reads a client-only value', () => {
  expect(simInputFindings(sourceTree(), exportMap())).toEqual([]);
});

test('each allowance is still needed', () => {
  for (const path of Object.keys(NOT_CALLERS)) expect(readFileSync(path, 'utf8'), path).toMatch(/engine\/script\//u);
  for (const [path, labels] of Object.entries(ALLOWED)) {
    expect(existsSync(path), path).toBe(true);
    const text = strip(readFileSync(path, 'utf8'));
    for (const label of Object.keys(labels)) expect(CLIENT_ONLY.find(([name]) => name === label)?.[1].test(text), `${path}: ${label}`).toBe(true);
  }
});

test('a sim caller that feeds a guest a client-only value fails the build', () => {
  const host = 'src/shared/engine/script/moduleV2.ts', exports = { './script/moduleV2': host };
  const clean = new Map([[host, 'export class ScriptModuleV2 {}'],
    ['src/server/game/caller.ts', "import { ScriptModuleV2 } from '../../shared/engine/script/moduleV2';\nexport const step = (m: ScriptModuleV2, tick: number) => m.step(tick, 1000, view => { view.setUint32(0, tick); }, () => 0);"]]);
  expect(simInputFindings(clean, exports)).toEqual([]);
  const clock = new Map(clean).set('src/server/game/caller.ts', "import { ScriptModuleV2 } from '@wildshard/engine/script/moduleV2';\n"
    + 'export const step = (m: ScriptModuleV2) => m.step(0, 1000, view => { view.setFloat64(0, performance.now()); }, () => 0);');
  expect(simInputFindings(clock, exports)).toEqual(['src/server/game/caller.ts reads a client-only value (wall clock)']);
  const random = new Map(clean).set(host, 'export class ScriptModuleV2 { seed = Math.random(); }');
  expect(simInputFindings(random, exports)).toEqual([`${host} reads a client-only value (Math.random)`]);
  const camera = new Map(clean).set('src/client/game/caller.ts', "import { ScriptModuleV2 } from '../../shared/engine/script/moduleV2';\nimport { cameraYaw } from '../engine/camera/rig';\n"
    + 'export const step = (m: ScriptModuleV2) => m.step(0, 1000, view => { view.setFloat64(0, cameraYaw()); }, () => 0);');
  expect(simInputFindings(camera, exports)).toEqual(['src/client/game/caller.ts imports client-only ../engine/camera/rig']);
});
