#!/usr/bin/env node
// Meta odd jobs 11-30 row 12 (J505): after `release.sh vX.Y.Z --merge-back`, remove the release branches and worktrees
// that release superseded. repo-kit's merge-back removes only its own `release/vX.Y.Z`; a release prepared and never
// tagged (v0.1.98, v0.1.103 and v0.1.104 were cut, then replaced by a newer cut) kept its branch on origin, its local
// branch and its `.worktrees/release-vX.Y.Z` worktree for days.
//
//   node src/scripts/release-prune.mjs vX.Y.Z [--dry-run]     from the primary engine checkout, after the merge-back
//
// A release branch older than vX.Y.Z goes only when its work is on main: `git cherry` against origin/main finds no
// commit but its own `chore(release): vA.B.C` stamp (the version and changelog of a release that never shipped, which a
// newer release replaces). Its worktree goes only when it is clean and on that branch's tip. Anything else is kept and
// named, never deleted: a branch with work main lacks, a local branch that differs from origin's, a dirty worktree.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const releaseTag = /^v(\d+)\.(\d+)\.(\d+)$/u;

/** @param {string} tag @returns {[number, number, number]|undefined} */
function parts(tag) {
  const match = releaseTag.exec(tag);
  return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Whether release `a` is older than release `b`. @param {[number, number, number]} a @param {[number, number, number]} b */
const older = (a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0;

/**
 * @typedef {object} PruneDeps
 * @property {string} root  The primary checkout (its `.worktrees/` holds the release worktrees).
 * @property {(args: string[], cwd?: string) => string} git  Runs git in `cwd` (default `root`), trimmed stdout; throws on failure.
 * @property {(line: string) => void} log
 * @property {boolean} [dryRun]
 */

/**
 * @param {string} tag  The release just merged back, `vX.Y.Z`.
 * @param {PruneDeps} deps
 * @returns {{removed: string[], kept: {branch: string, why: string}[]}}
 */
export function pruneSuperseded(tag, deps) {
  const current = parts(tag);
  if (current === undefined) throw new Error(`release prune: ${tag} is not a release tag vX.Y.Z`);
  const {root, git, log} = deps;
  git(['fetch', '--quiet', '--prune', 'origin']);
  const refs = git(['for-each-ref', '--format=%(refname)', 'refs/heads/release/', 'refs/remotes/origin/release/']).split('\n').filter(Boolean);
  const versions = [...new Set(refs.map(ref => ref.replace(/^refs\/(heads|remotes\/origin)\/release\//u, '')))]
    .filter(version => { const v = parts(version); return v !== undefined && older(v, current); })
    .sort((a, b) => (older(/** @type {any} */ (parts(a)), /** @type {any} */ (parts(b))) ? -1 : 1));
  /** @type {string[]} */
  const removed = [];
  /** @type {{branch: string, why: string}[]} */
  const kept = [];
  for (const version of versions) {
    const branch = `release/${version}`;
    const local = refs.includes(`refs/heads/${branch}`) ? git(['rev-parse', `refs/heads/${branch}`]) : undefined;
    const remote = refs.includes(`refs/remotes/origin/${branch}`) ? git(['rev-parse', `refs/remotes/origin/${branch}`]) : undefined;
    const keep = (/** @type {string} */ why) => { kept.push({branch, why}); log(`release prune: kept ${branch}: ${why}`); };
    if (local !== undefined && remote !== undefined && local !== remote) { keep(`local ${local.slice(0, 10)} differs from origin ${remote.slice(0, 10)}`); continue; }
    const tip = /** @type {string} */ (local ?? remote);
    // `+` is a commit whose change main lacks; a cherry-picked fix main already has reads `-`.
    const unmerged = git(['cherry', '-v', 'refs/remotes/origin/main', tip]).split('\n').filter(line => line.startsWith('+ '));
    const work = unmerged.filter(line => line.split(' ').slice(2).join(' ') !== `chore(release): ${version}`);
    if (work.length > 0) { keep(`${work.length} commit(s) not on main, first ${work[0]?.slice(2, 12)}`); continue; }
    const tree = join(root, '.worktrees', `release-${version}`);
    if (existsSync(tree)) {
      let why = '';
      try {
        if (git(['rev-parse', 'HEAD'], tree) !== tip) why = 'its worktree is not on the branch tip';
        else if (git(['status', '--porcelain'], tree) !== '') why = 'its worktree has changes';
      } catch { why = 'its worktree could not be read'; }
      if (why !== '') { keep(why); continue; }
    }
    const hadTree = existsSync(tree);
    if (deps.dryRun) { log(`release prune: would remove ${branch}${hadTree ? ' and its worktree' : ''}`); removed.push(branch); continue; }
    try {
      if (hadTree) git(['worktree', 'remove', tree]);
      if (local !== undefined) git(['branch', '-D', branch]);
    } catch (error) { keep(`could not remove it here: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`); continue; }
    if (remote !== undefined) {
      try { git(['push', '--quiet', 'origin', '--delete', branch]); }
      catch { keep(`origin's branch could not be deleted: git push origin --delete ${branch}`); continue; }
    }
    removed.push(branch);
    log(`release prune: removed ${branch}${hadTree ? ' and its worktree' : ''}, superseded by ${tag}`);
  }
  log(`release prune: ${removed.length} superseded release branch(es) ${deps.dryRun ? 'to remove' : 'removed'}, ${kept.length} kept`);
  return {removed, kept};
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const tag = args.find(arg => !arg.startsWith('--'));
  if (tag === undefined || args.some(arg => arg.startsWith('--') && arg !== '--dry-run')) {
    console.error('usage: node src/scripts/release-prune.mjs vX.Y.Z [--dry-run]');
    process.exit(2);
  }
  const git = (/** @type {string[]} */ argv, cwd = root) => execFileSync('git', argv, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
  try {
    const {kept} = pruneSuperseded(tag, {root, git, log: line => console.log(line), dryRun: args.includes('--dry-run')});
    // A kept branch is a note, never a failed merge-back: the release has shipped.
    if (kept.length > 0) console.log('release prune: inspect the kept branches above; delete one by hand once its work is on main');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
