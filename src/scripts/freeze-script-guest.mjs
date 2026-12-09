#!/usr/bin/env node
// CC59h: pin one script guest for the test harnesses (test/fixtures/decisionHarness.ts). `compileScript` pins a
// pre-v2 guest, which only the refusal tests feed the host.
// Tests load no compiler: they read source-keyed snapshots in test/fixtures/sdk-built/script-guests. This tool
// compiles one source with sharddev's real compiler (AssemblyScript plus structural fuel metering) and writes
// the snapshot the harness reads, keyed exactly as scriptGuests.ts keys it.
//
//   WS_SHARDDEV=~/projects/games/wildshard/sharddev node --import ./src/scripts/format-hook.mjs src/scripts/freeze-script-guest.mjs < request.json
//
// (the hook strips @wildshard/format's raw .ts, which sharddev's compiler imports from node_modules)
//
// request.json is the JSON `["compileScript", [source, options]]`. The harness writes it for you when a test
// runs with WS_FREEZE_GUESTS=1 and a pin is missing. WASM-HOST H24: `["compileSimV2", [program, { io, ioBytes }]]`
// pins an ABI-2 sim guest the same way, for `frozenSimGuest`. WASM-HOST H13: `["compileDecisionScripts", [rows,
// registries, authored, options]]` (Maps as {map: [...entries]}) pins a whole decision compile, rows under abi '1.0' or
// '2.0', rows and blobs in one JSON, for `pinnedDecisionRows`; `["compileReturnProjectionV2", [row, registries, authored,
// options]]` pins a return projection's dual compile for `pinnedReturnProjection`; `["compileNumericScriptV2", [entry, sources, options]]` pins
// a numeric script (script lane, item hook, director) on ABI v2 for `numericGuest`.
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

// sharddev's compiler is TypeScript with extensionless relative imports; Node strips the types itself.
registerHooks({ resolve(spec, context, next) {
  try { return next(spec, context); } catch (error) {
    if ((spec.startsWith('.') || spec.startsWith('/')) && context.parentURL !== undefined) {
      for (const suffix of ['.ts', '/index.ts']) {
        const url = new URL(spec + suffix, context.parentURL);
        if (existsSync(fileURLToPath(url))) return next(url.href, context);
      }
    }
    throw error;
  }
} });

const sharddev = process.env.WS_SHARDDEV;
if (sharddev === undefined || !existsSync(resolve(sharddev, 'packages/sdk/src/sharddev/bake/compileScript.ts'))) {
  throw new Error('Set WS_SHARDDEV to a sharddev checkout');
}
const request = JSON.parse(readFileSync(0, 'utf8'));
// Compilers by their path under sharddev's packages/sdk/src, and the engine harness that reads their pins.
const compilers = { compileScript: ['sharddev/bake/compileScript.ts', 'test/fixtures/decisionHarness.ts'], compileSimV2: ['sharddev/test/compileSimV2.ts', 'test/fixtures/sdk-built/scriptGuests.ts#frozenSimGuest'],
  compileDecisionScripts: ['sharddev/buildDecisionScripts.ts', 'test/fixtures/decisionHarness.ts'],
  compileNumericScriptV2: ['sharddev/numericScriptV2.ts', 'test/fixtures/sdk-built/scriptGuests.ts#numericGuest'],
  compileReturnProjectionV2: ['sharddev/returnProjectionV2.ts', 'test/fixtures/sdk-built/scriptGuests.ts#pinnedReturnProjection'],
  compileDecisionGuestV2: ['sharddev/bake/compileScriptV2.ts', 'test/fixtures/decisionHarness.ts'] };
if (!Array.isArray(request) || !Object.hasOwn(compilers, request[0]) || !Array.isArray(request[1])) throw new Error(`Expected [${Object.keys(compilers).join(' | ')}, [arguments]]`);
const [method, args] = request, [file, harness] = compilers[/** @type {keyof typeof compilers} */ (method)];
const sdk = (/** @type {string} */ path) => import(pathToFileURL(resolve(sharddev, 'packages/sdk/src', path)).href);
// WASM-HOST H13: `["compileDecisionGuestV2", [source, { pages }]]` compiles a hand-written ABI v2 decision guest (the
// decision harness's `guestSourceV2`) over sharddev's own decision core and v2 frame, the cores the shipped glue uses.
const compile = method === 'compileDecisionGuestV2'
  ? async (/** @type {string} */ source, /** @type {{ pages: number }} */ options) => {
    const [{ compileScriptV2 }, { decisionCoreV2Source, decisionLayoutV2, DECISION_V2_IO }, { v2CoreSource }] = await Promise.all([
      sdk('sharddev/bake/compileScriptV2.ts'), sdk('sharddev/decisionScriptBindingsV2.ts'), sdk('sharddev/as/wsV2.ts')]);
    return compileScriptV2(source, { maximumPages: options.pages, ioBytes: decisionLayoutV2(options.pages).bytes, lane: 'sim',
      sources: { 'sdk/as/wsDecisionV2.ts': decisionCoreV2Source(), 'sdk/as/wsV2.ts': v2CoreSource(DECISION_V2_IO) } });
  }
  : (await sdk(file))[method];
const key = createHash('sha256').update(JSON.stringify([method, args])).digest('hex');
const folder = resolve(fileURLToPath(new URL('../../test/fixtures/sdk-built/script-guests', import.meta.url)));
const commit = execFileSync('git', ['-C', sharddev, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const pinned = { method, arguments: args, sourceRepository: 'project-wildshard/sharddev', sourceCommit: commit };
if (method === 'compileDecisionScripts' || method === 'compileReturnProjectionV2') {
  // Whole decision compiles take Maps, which the request carries as {map: [...entries]} (scriptGuests.ts keys them so).
  /** @type {(value: unknown) => unknown} */
  const revive = value => Array.isArray(value) ? value.map(revive) : value !== null && typeof value === 'object'
    ? (Object.keys(value).length === 1 && 'map' in value && Array.isArray(value.map) ? new Map(/** @type {[unknown, unknown][]} */ (value.map.map(revive)))
      : Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, revive(inner)]))) : value;
  /** @param {Uint8Array} bytes */
  const base64 = bytes => Buffer.from(bytes).toString('base64');
  const built = await compile(.../** @type {unknown[]} */ (revive(args)));
  // H13: a return projection's dual compile keeps its v1 row and witness beside its v2 candidate and module. Since sharddev
  // d8709480 the compile ships no witness: its `script` (the row, named) stands as the legacy row and the witness is empty.
  const pin = method === 'compileReturnProjectionV2' ? { legacy: built.legacy ?? { script: built.script, bytes: '' }, candidate: built.candidate, binary: base64(built.binary),
    witness: built.witness === undefined ? '' : base64(built.witness) }
    : { rows: built.rows, blobs: built.blobs.map((/** @type {{ bytes: Uint8Array }} */ blob) => ({ bytes: base64(blob.bytes) })) };
  writeFileSync(resolve(folder, `${key}.json`), `${JSON.stringify({ ...pinned, ...pin })}\n`);
} else {
  const bytes = await compile(...args), sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(resolve(folder, `${key}.wasm`), bytes);
  writeFileSync(resolve(folder, `${key}.json`), `${JSON.stringify({ ...pinned, file: `${key}.wasm`, sha256 })}\n`);
}
// The manifest names every pinned file; harness pins share one extension entry.
const manifestPath = resolve(folder, 'manifest.json'), manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let extension = manifest.extensions.find((/** @type {{ harness?: string }} */ row) => row.harness === harness);
if (extension === undefined) {
  extension = { harness, sourceRepository: 'project-wildshard/sharddev', compiler: `sharddev packages/sdk/src/${file} (AssemblyScript 0.28.20 plus structural fuel metering)`,
    capture: 'WS_FREEZE_GUESTS=1 WS_SHARDDEV=<checkouts>/sharddev runs src/scripts/freeze-script-guest.mjs per missing guest', files: [] };
  manifest.extensions.push(extension);
}
if (!extension.files.includes(`${key}.json`)) extension.files.push(`${key}.json`);
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`${key}\n`);
