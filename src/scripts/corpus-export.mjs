#!/usr/bin/env node
// J506 (Jake, 2026-11-23 ~20:55 Cancún: "export a copy of Brascap Messe into the corpus of both short format and of the
// engine"): engine's pinned copy of a zone's build, run by hand. It mirrors shard-format's corpus export (SS4, J342): a
// zone's source lives in its shard repo; engine keeps the shard file folder one pinned commit of it builds, in
// test/fixtures/corpus/<slug>/, beside its pin <slug>.pin.json, and a test reads it. This script:
//   1. resolves the commit in a local checkout of the zone's shard repo;
//   2. extracts that commit with `git archive` into tmp/corpus-export/<slug>/ (never the checkout's working tree);
//   3. installs its own lockfile there (`pnpm install --frozen-lockfile --ignore-scripts`);
//   4. runs `wildshard build .` there, from the sdk that commit pins;
//   5. replaces test/fixtures/corpus/<name>/ (`--as`) with the built folder, less blobs/glb/, and writes the pin beside it.
// blobs/glb/ stays out: one zone's is about 19 MB in 40-odd files, some over engine's 1 MB blob cap and the whole export
// over its 10 MB push cap (src/scripts/storage-policy.json). The pin keeps the full folder's tree hash and file count, the
// same numbers shard-format's pin carries, so the two copies are provably one build; `kept` hashes what engine holds.
// Nothing runs in CI (no cross-repo CI, J342); the test checks the committed folder against the pin.
//   node src/scripts/corpus-export.mjs --zone <slug> --as <name> [--commit <rev>] [--repo <checkout>] [--repo-url <url>] [--floor <rev>]
//        [--check] [--keep]
// --commit defaults to the pin's commit; --repo to the sibling checkout named by the pin's repo URL (`--repo-url` for a
// first export); --floor (kept in the pin) is the oldest commit an export may bake; --check builds and compares, writing
// nothing, and exits 1 on a difference.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OMIT = 'blobs/glb/';

/**
 * @typedef {{ about: string, repo: string, commit: string, floor?: string, folder: string, files: number, tree: string,
 *   omitted: { prefix: string, files: number, bytes: number }, kept: { files: number, tree: string } }} Pin
 */

/** Every regular file under `folder`, as sorted `/`-joined relative paths. @param {string} folder @returns {string[]} */
export function listFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

/** One hash for a set of files: sha256 over each file's `path NUL sha256 LF`, in path order (shard-format's treeHash).
 * @param {string} folder @param {readonly string[]} [files] @returns {string} */
export function treeHash(folder, files = listFiles(folder)) {
  const tree = createHash('sha256');
  for (const file of files) {
    tree.update(`${file}\0${createHash('sha256').update(readFileSync(path.join(folder, file))).digest('hex')}\n`);
  }
  return tree.digest('hex');
}

/** @param {string} pin @returns {Pin | undefined} */
function readPin(pin) { return existsSync(pin) ? JSON.parse(readFileSync(pin, 'utf8')) : undefined; }

/** @param {string} command @param {readonly string[]} args @param {string} cwd */
function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function main() {
  const args = process.argv.slice(2);
  /** @param {string} name */
  const flag = (name) => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
  const check = args.includes('--check'), keep = args.includes('--keep');
  const slug = flag('--zone');
  if (slug === undefined || !/^[a-z0-9][a-z0-9-]*$/u.test(slug)) throw new Error('pass --zone <slug>');
  // HOST-AUDIT HA5: the folder is named by `--as` (a word for the build, never the zone's name), the slug stays the build's
  const name = flag('--as');
  if (name === undefined || !/^[a-z0-9][a-z0-9-]*$/u.test(name)) throw new Error('pass --as <folder name> (not the slug)');
  const folder = `test/fixtures/corpus/${name}`, exported = path.join(ROOT, folder), pinFile = path.join(ROOT, `${folder}.pin.json`);
  const pinned = readPin(pinFile);
  const repoUrl = flag('--repo-url') ?? pinned?.repo;
  if (repoUrl === undefined) throw new Error(`no pin for ${slug} yet: pass --repo-url <its shard repo's URL>`);
  const repoName = path.basename(new URL(repoUrl).pathname);
  const repo = path.resolve(ROOT, flag('--repo') ?? `../${repoName}`);
  const rev = flag('--commit') ?? pinned?.commit;
  if (rev === undefined) throw new Error(`no pin for ${slug} yet: pass --commit <${repoName} commit>`);
  if (!existsSync(path.join(repo, '.git'))) throw new Error(`no ${repoName} checkout at ${repo} (pass --repo <path>)`);
  const commit = run('git', ['rev-parse', '--verify', `${rev}^{commit}`], repo).trim();
  const floor = flag('--floor') ?? pinned?.floor;
  if (floor !== undefined) {
    try { run('git', ['merge-base', '--is-ancestor', floor, commit], repo); } catch {
      throw new Error(`${commit} does not contain the pin's floor ${floor.slice(0, 7)}: pin that commit or a later one`);
    }
  }

  const work = path.join(ROOT, 'tmp/corpus-export', slug);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  try {
    const archive = path.join(work, 'source.tar'), source = path.join(work, 'source');
    mkdirSync(source);
    run('git', ['archive', '--format=tar', '-o', archive, commit], repo);
    run('tar', ['-xf', archive, '-C', source], work);
    run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts'], source);
    run('pnpm', ['exec', 'wildshard', 'build', '.'], source);
    // sdk 0.10 builds into out/<slug>/; older sdks wrote public/shardfiles/<slug>/
    const built = [path.join(source, 'out', slug), path.join(source, 'public/shardfiles', slug)].find((dir) => existsSync(path.join(dir, 'shard.json'))) ?? path.join(source, 'out', slug);
    const index = JSON.parse(readFileSync(path.join(built, 'shard.json'), 'utf8'));
    if (index.identity?.slug !== slug) throw new Error(`the build at ${commit} is not ${slug}`);
    const all = listFiles(built), kept = all.filter((file) => !file.startsWith(OMIT)), omitted = all.filter((file) => file.startsWith(OMIT));
    /** @type {Pin} */
    const pin = {
      about: `J506: ${folder}/ is \`wildshard build\` of this ${repoName} commit less ${OMIT} (engine's blob and push caps), written by node src/scripts/corpus-export.mjs --zone ${slug} --as ${name}. files and tree are the whole build's, as shard-format's corpus/exports/${slug}.pin.json gives them; kept is what engine holds. Do not edit it by hand: change ${repoName}, then re-export.`,
      repo: repoUrl,
      commit,
      ...(floor === undefined ? {} : { floor }),
      folder,
      files: all.length,
      tree: treeHash(built, all),
      omitted: { prefix: OMIT, files: omitted.length, bytes: omitted.reduce((sum, file) => sum + readFileSync(path.join(built, file)).length, 0) },
      kept: { files: kept.length, tree: treeHash(built, kept) },
    };
    const short = commit.slice(0, 7);
    if (check) {
      const same = existsSync(exported) && treeHash(exported) === pin.kept.tree && pinned?.commit === commit && pinned.tree === pin.tree;
      process.stdout.write(same
        ? `ok: ${folder} is ${repoName} ${short} (${pin.kept.files} of ${pin.files} files, tree ${pin.tree})\n`
        : `stale: ${repoName} ${short} builds tree ${pin.tree}; committed is ${pinned?.tree ?? 'none'} at ${pinned?.commit.slice(0, 7) ?? 'none'}\n`);
      if (!same) process.exitCode = 1;
      return;
    }
    rmSync(exported, { recursive: true, force: true });
    mkdirSync(exported, { recursive: true });
    for (const file of kept) { mkdirSync(path.dirname(path.join(exported, file)), { recursive: true }); cpSync(path.join(built, file), path.join(exported, file)); }
    writeFileSync(pinFile, `${JSON.stringify(pin, undefined, 2)}\n`);
    process.stdout.write(`exported ${repoName} ${short} to ${folder}: ${pin.kept.files} of ${pin.files} files (less ${omitted.length} in ${OMIT}), tree ${pin.tree}\n`);
  } finally {
    if (!keep) rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
