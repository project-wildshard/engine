#!/usr/bin/env node
// CC59h: pin one ABI-1 decision guest for the decision test harness (test/fixtures/decisionHarness.ts).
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
// pins an ABI-2 sim guest the same way, for `frozenSimGuest`.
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
const compilers = { compileScript: ['sharddev/bake/compileScript.ts', 'test/fixtures/decisionHarness.ts'], compileSimV2: ['sharddev/test/compileSimV2.ts', 'test/fixtures/sdk-built/scriptGuests.ts#frozenSimGuest'] };
if (!Array.isArray(request) || !Object.hasOwn(compilers, request[0]) || !Array.isArray(request[1])) throw new Error('Expected ["compileScript" or "compileSimV2", [source, options]]');
const [method, args] = request, [file, harness] = compilers[/** @type {keyof typeof compilers} */ (method)];
const compile = (await import(pathToFileURL(resolve(sharddev, 'packages/sdk/src', file)).href))[method];
const bytes = await compile(...args);
const key = createHash('sha256').update(JSON.stringify([method, args])).digest('hex');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const folder = resolve(fileURLToPath(new URL('../../test/fixtures/sdk-built/script-guests', import.meta.url)));
const commit = execFileSync('git', ['-C', sharddev, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
writeFileSync(resolve(folder, `${key}.wasm`), bytes);
writeFileSync(resolve(folder, `${key}.json`), `${JSON.stringify({ method, arguments: args, sourceRepository: 'project-wildshard/sharddev', sourceCommit: commit, file: `${key}.wasm`, sha256 })}\n`);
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
