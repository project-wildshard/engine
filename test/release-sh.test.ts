// @vitest-environment node
// Meta odd jobs 11-30 row 10: docs/server-release.md finishes a release with `src/scripts/release.sh vX.Y.Z --merge-back`,
// but the wrapper handed every argument to release-train.ts, which refused `--merge-back` as an unknown option. The
// wrapper now sends repo-kit's phases to repo-kit's helper; after a merge-back it prunes the superseded release branches
// (row 12) and proves npm latest (row 11). Stubs stand in for every script it runs: nothing merges, prunes or publishes.
import {spawnSync} from 'node:child_process';
import {chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

/** An engine checkout holding the real wrapper beside a repo-kit folder, every script it calls a stub that logs its argv. */
function rig(kitExit = 0) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-sh-')));
  roots.push(root);
  const engine = join(root, 'engine'), scripts = join(engine, 'src/scripts'), log = join(root, 'calls.log');
  mkdirSync(join(scripts, 'page-release'), {recursive: true});
  mkdirSync(join(root, 'repo-kit'));
  copyFileSync(join(import.meta.dirname, '../src/scripts/release.sh'), join(scripts, 'release.sh'));
  const stub = (name: string) => `(await import('node:fs')).appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name)} + ' ' + process.argv.slice(2).join(' ') + '\\n');\n`;
  writeFileSync(join(scripts, 'release-train.ts'), stub('train'));
  writeFileSync(join(scripts, 'release-prune.mjs'), stub('prune'));
  writeFileSync(join(scripts, 'page-release/npm-final.mjs'), stub('npm'));
  writeFileSync(join(root, 'repo-kit/release.sh'), `#!/usr/bin/env bash\necho "kit $*" >> ${JSON.stringify(log)}\nexit ${kitExit}\n`);
  chmodSync(join(root, 'repo-kit/release.sh'), 0o755);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && key !== 'WS_REPO_KIT_RELEASE'));
  const run = (...args: string[]) => {
    const result = spawnSync('bash', [join(scripts, 'release.sh'), ...args], {cwd: engine, encoding: 'utf8', env});
    let calls: string[] = [];
    try { calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean); } catch { /* nothing ran */ }
    rmSync(log, {force: true});
    return {status: result.status, stderr: result.stderr, calls};
  };
  spawnSync('git', ['init', '--quiet', engine], {env});
  return {run};
}

test('the documented merge-back reaches repo-kit, then prunes superseded release branches and proves npm latest', () => {
  const {run} = rig();
  expect(run('v0.1.105', '--merge-back')).toEqual({status: 0, stderr: '', calls: ['kit v0.1.105 --merge-back', 'prune v0.1.105', 'npm v0.1.105']});
});

test("repo-kit's other phases go to repo-kit alone; the train keeps every other call", () => {
  const {run} = rig();
  expect(run('v0.1.106', '--prepare', '--from', 'abc', '--notes', 'n.md').calls).toEqual(['kit v0.1.106 --prepare --from abc --notes n.md']);
  expect(run('v0.1.106', '--finish').calls).toEqual(['kit v0.1.106 --finish']);
  expect(run('v0.1.106', '--published').calls).toEqual(['kit v0.1.106 --published']);
  expect(run('v0.1.106', '--notes', 'n.md', '--on-demand').calls).toEqual(['train v0.1.106 --notes n.md --on-demand']);
});

test('a refused merge-back prunes nothing and fails', () => {
  const {run} = rig(1);
  const result = run('v0.1.105', '--merge-back');
  expect(result.status).toBe(1);
  expect(result.calls).toEqual(['kit v0.1.105 --merge-back']);
});
