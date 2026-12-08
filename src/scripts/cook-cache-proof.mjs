#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER2b's local proof: the MacBook's kept cook caches carry across a cook bump that leaves the
// encoders alone. It cooks one pinned zone with the job code of tree A, then of tree B, both against the same named part and
// encode caches (as cook-prefill.mjs names them), and reports each cook's seconds and how many texture encodes each added.
// It passes when B's cook takes under 15 s and adds no encode (every texture a cache hit). Each tree needs its own install.
// Nothing is published; the shardfile is read from the public API.
//
//   node --import ./src/scripts/bake-loader.mjs src/scripts/cook-cache-proof.mjs <tree A> <tree B> <slug> [--work=<dir>]
import {copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';

const root = resolve(import.meta.dirname, '../..');
const {values, positionals} = parseArgs({allowPositionals: true, options: {work: {type: 'string'}}});
const [treeA, treeB, slug] = positionals;
if (treeA === undefined || treeB === undefined || slug === undefined) throw new Error('usage: cook-cache-proof.mjs <tree A> <tree B> <slug> [--work=<dir>]');
const {apiSource} = await import('../cook/game/cookWorker.ts');
const {DEFAULT_LIMITS, runJob} = await import('../cook/game/cookRunJob.ts');
const {agentFetch} = await import('./agent-requests.mjs');
const {rendererRevision} = await import('./renderer-revision.mjs');
const {withCookCpu} = await import('./cook-cpu.mjs');
const {api, shards} = /** @type {{api: string, shards: {slug: string, hash: string, shardVersion: string}[]}} */ (
  JSON.parse(await (await import('node:fs/promises')).readFile(join(root, 'test/pins/shardfiles.json'), 'utf8')));
const found = shards.find(row => row.slug === slug);
if (found === undefined) throw new Error(`${slug} is not pinned`);
const pin = found;

const work = values.work === undefined ? mkdtempSync(join(root, 'tmp', 'cook-cache-proof-')) : resolve(values.work);
const caches = {parts: join(work, 'cache', 'parts'), encodes: join(work, 'cache', 'encodes')};
process.env['COOK_PART_CACHE'] = caches.parts; process.env['COOK_ENCODE_CACHE'] = caches.encodes;
const encodes = () => { try { return readdirSync(caches.encodes).filter(name => name.endsWith('.ktx2')).length; } catch { return 0; } };
const tar = join(work, `${slug}.tar`);
mkdirSync(work, {recursive: true});
writeFileSync(tar, await apiSource(api, agentFetch, undefined, true).download(pin.hash));

/** @param {string} tree @param {string} name */
async function cook(tree, name) {
  // As the worker does: the job reads its shardfile from its own folder, which its sandbox grants.
  const at = resolve(tree), job = join(work, 'jobs', name), input = join(job, 'shard.tar');
  rmSync(job, {recursive: true, force: true}); mkdirSync(job, {recursive: true}); copyFileSync(tar, input);
  const before = encodes(), started = Date.now();
  // A tree from `git archive` has no history to read a renderer revision from; it only names the job's sidecar, which this skips.
  let renderer; try { renderer = rendererRevision(at); } catch { renderer = undefined; }
  const outcome = await runJob({root: at, ...(renderer === undefined ? {} : {renderer}), execPath: process.execPath, loader: join(at, 'src/scripts/bake-loader.mjs'),
    script: join(at, 'src/scripts/cook-job.mjs'), wrap: [], limits: {...DEFAULT_LIMITS, seconds: 3600, cpuSlots: 4}},
  input, join(job, 'out'), slug, undefined, undefined, undefined, {shardVersion: pin.shardVersion});
  const seconds = (Date.now() - started) / 1000;
  if (outcome.kind !== 'cooked') throw new Error(`${name} cook ${outcome.kind}: ${outcome.reason}`);
  const row = {tree: at, seconds: Number(seconds.toFixed(1)), newEncodes: encodes() - before, kept: encodes()};
  console.log(`cook-cache-proof ${slug} ${name}: ${JSON.stringify(row)}`);
  return row;
}

// Meta WASM-HOST H19: both cooks run on one CPU grant (cook-cpu.mjs), so a proof can't starve release QA.
const [first, second] = await withCookCpu(4, line => { console.log(line); }, async () => [await cook(treeA, 'a'), await cook(treeB, 'b')]);
const pass = second.seconds < 15 && second.newEncodes === 0;
console.log(`cook-cache-proof ${slug}: ${pass ? 'PASS' : 'FAIL'}: tree B cooked in ${second.seconds} s with ${second.newEncodes} new encodes`
  + ` (tree A ${first.seconds} s, ${first.newEncodes} encodes kept)`);
if (values.work === undefined) rmSync(work, {recursive: true, force: true});
process.exitCode = pass ? 0 : 1;
