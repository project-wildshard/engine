// @vitest-environment node
// Meta odd jobs 11-30 row 12: v0.1.98, v0.1.103 and v0.1.104 were cut and replaced by a newer cut, and their branches
// (local and origin) and `.worktrees/release-*` stayed after v0.1.105 shipped. After a merge-back, release-prune.mjs
// removes every older release branch whose work is on main, and keeps and names anything else. Real git, throwaway repos.
import {existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';
import {pruneSuperseded} from '../src/scripts/release-prune.mjs';
import {createTempRepo, type TempRepo} from '../src/test/helpers/git';

const repos: TempRepo[] = [];
afterEach(() => { for (const repo of repos.splice(0)) repo.cleanup(); });

function world() {
  const repo = createTempRepo();
  repos.push(repo);
  const {git, commit, dir} = repo;
  const origin = join(dir, '..', 'origin.git');
  git(['init', '--quiet', '--bare', origin]);
  git(['remote', 'add', 'origin', origin]);
  commit({'package.json': '{"version":"0.1.2"}\n', 'src.txt': 'one\n'}, 'feat: one');
  /** A release cut from main: its own version stamp, as repo-kit's prepare writes it, plus any extra commits. */
  const cut = (version: string, extra: Record<string, string>[] = [], worktree = false) => {
    const branch = `release/${version}`;
    const tree = join(dir, '.worktrees', `release-${version}`);
    if (worktree) git(['worktree', 'add', '--quiet', '-b', branch, tree, 'main']);
    else git(['branch', branch, 'main']);
    const cwd = worktree ? tree : dir;
    if (!worktree) git(['switch', '--quiet', branch]);
    commit({'package.json': `{"version":"${version.slice(1)}"}\n`, 'CHANGELOG.md': `## ${version}\n`}, `chore(release): ${version}`, cwd);
    for (const files of extra) commit(files, `fix: on ${version}`, cwd);
    if (!worktree) git(['switch', '--quiet', 'main']);
    git(['push', '--quiet', 'origin', branch]);
    return tree;
  };
  const shipped = cut('v0.1.3');
  git(['tag', 'v0.1.3', 'release/v0.1.3']);
  git(['merge', '--quiet', '--no-ff', '-m', 'chore(release): merge v0.1.3', 'v0.1.3']);
  commit({'src.txt': 'two\n'}, 'feat: two');
  const replaced = cut('v0.1.4', [], true);
  const picked = cut('v0.1.5', [{'src.txt': 'three\n'}]);
  commit({'src.txt': 'three\n'}, 'feat: three (the fix v0.1.5 picked)');
  const unmerged = cut('v0.1.6', [{'only.txt': 'release-only work\n'}]);
  const dirty = cut('v0.1.7', [], true);
  writeFileSync(join(dirty, 'stray.txt'), 'uncommitted\n');
  const newer = cut('v0.1.9');
  commit({'src.txt': 'four\n'}, 'feat: four');
  git(['push', '--quiet', 'origin', 'main']);
  void shipped; void picked; void unmerged; void newer;
  return {repo, replaced, dirty};
}

const branches = (repo: TempRepo) => ({
  local: repo.git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/release/']).split('\n').filter(Boolean),
  remote: repo.git(['ls-remote', '--heads', 'origin', 'release/*']).split('\n').filter(Boolean).map(line => line.split('refs/heads/')[1]),
});

test('a merge-back removes the release branches and worktrees it superseded and keeps any with work main lacks', () => {
  const {repo, replaced, dirty} = world();
  const lines: string[] = [];
  const result = pruneSuperseded('v0.1.8', {root: repo.dir, git: (args, cwd) => repo.git(args, cwd), log: line => { lines.push(line); }});
  expect(result.removed).toEqual(['release/v0.1.3', 'release/v0.1.4', 'release/v0.1.5']);
  expect(result.kept.map(row => row.branch)).toEqual(['release/v0.1.6', 'release/v0.1.7']);
  expect(result.kept[0]?.why).toMatch(/1 commit\(s\) not on main/u);
  expect(result.kept[1]?.why).toBe('its worktree has changes');
  expect(existsSync(replaced)).toBe(false);
  expect(existsSync(join(dirty, 'stray.txt'))).toBe(true);
  // v0.1.9 is newer than the release merged back, so it is in flight and untouched.
  expect(branches(repo)).toEqual({local: ['release/v0.1.6', 'release/v0.1.7', 'release/v0.1.9'], remote: ['release/v0.1.6', 'release/v0.1.7', 'release/v0.1.9']});
  expect(lines.at(-1)).toBe('release prune: 3 superseded release branch(es) removed, 2 kept');
});

test('a dry run removes nothing', () => {
  const {repo, replaced} = world();
  const before = branches(repo);
  const result = pruneSuperseded('v0.1.8', {root: repo.dir, git: (args, cwd) => repo.git(args, cwd), log: () => {}, dryRun: true});
  expect(result.removed).toEqual(['release/v0.1.3', 'release/v0.1.4', 'release/v0.1.5']);
  expect(branches(repo)).toEqual(before);
  expect(existsSync(replaced)).toBe(true);
  expect(() => pruneSuperseded('0.1.8', {root: repo.dir, git: (args, cwd) => repo.git(args, cwd), log: () => {}})).toThrow(/not a release tag/u);
});
