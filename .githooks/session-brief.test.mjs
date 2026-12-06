// Tests for the peers section of .agents/hooks/session-brief.sh, with a
// fake `hc` (herdr-core) on PATH: `hc ls` lists terminals, `hc get <t>`
// gives one, with the folder its agent works in now.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { fixtureScratch } from '../src/test/.kit/owned-scratch.mjs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const IDENTITY = /^(?:HC_|HERDR_)|^CLAUDE_CODE_SESSION_ID$/;
// Every git these tests run. No GIT_* from a hook running this suite: its GIT_DIR or GIT_INDEX_FILE would point a
// fixture's git at the outer repo. No user or system config. No auto maintenance: from Git 2.54 every commit starts a
// detached `git maintenance run --auto`, whose geometric repack (--cruft -d) runs in the fixture from its first commit.
// The repacks overlap the next commits and drop the newest commit's loose object, so the following commit dies with
// "fatal: could not parse HEAD" (shard-format's push gate, 12-06, three times in a row; sharddev's, 12-02).
const sandboxEnv = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !IDENTITY.test(key))),
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'maintenance.auto', GIT_CONFIG_VALUE_0: 'false', GIT_CONFIG_KEY_1: 'gc.auto', GIT_CONFIG_VALUE_1: '0',
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
});
const CANONICAL = dirname(spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {encoding: 'utf8', env: sandboxEnv()}).stdout.trim());
const BRIEF = join(ROOT, '.agents', 'hooks', 'session-brief.sh');
// A commit hook runs these tests with git's own GIT_DIR and GIT_INDEX_FILE set: a temp repo's `git init` would then
// re-init the real checkout and the brief would read it (meta QA 11-25 row 29, "could not parse HEAD" in a commit).
const noGit = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const bin = fixtureScratch('repo-hc');
after(() => rmSync(bin, { recursive: true, force: true }));

const terminal = (address, cwd, { msg = '', state = 'working', labels = {}, agent = 'claude-code' } = {}) => ({
  address, agent, state: 'live', status: { app: agent, msg, state }, cwd: '/launched/elsewhere', foreground: { cwd }, labels,
});
const TERMINALS = join(bin, 'terminals.json');
writeFileSync(TERMINALS, JSON.stringify([
  terminal('t1', ROOT, { msg: 'Me, myself' }),
  terminal('t2', CANONICAL, { state: 'idle', msg: 'Build the queue view' }),
  terminal('t3', join(CANONICAL, '.claude/worktrees/agent-x/src'), { msg: 'busy', labels: { goal: 'scaffold' } }),
  terminal('t4', join(CANONICAL, 'docs')),
  terminal('t5', '/Users/someone/other-repo', { msg: 'Other repo' }),
  terminal('t6', CANONICAL, { agent: 'bash', msg: 'a shell' }),
]));
writeFileSync(join(bin, 'hc'), `#!/usr/bin/env bash\ncase "$1" in\n  ls) jq -c '{terminals: [.[] | {address, agent, state}]}' "${TERMINALS}" ;;\n  get) jq -c --arg t "$2" '.[] | select(.address == $t)' "${TERMINALS}" ;;\nesac\n`);
chmodSync(join(bin, 'hc'), 0o755);

const brief = (env, input = '') => {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !IDENTITY.test(key)));
  const result = spawnSync('bash', [BRIEF], { input, encoding: 'utf8', env: { ...clean, PATH: `${bin}:${process.env.PATH}`, ...env } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split('-- live plans')[0];
};

describe('session brief: hc peers', () => {
  test('lists the other agents in this repo, not self, shells or other repos', () => {
    const out = brief({ HC_TERMINAL_ID: 't1' });
    assert.match(out, /t2 {2}idle {2}Build the queue view {2}\[main\]/);
    assert.match(out, /t3 {2}working {2}scaffold {2}\[\.claude\/worktrees\/agent-x\]/);
    assert.match(out, /t4 {2}working {2}\(no goal set\) {2}\[main\]/);
    assert.match(out, /commit only your own paths/);
    assert.doesNotMatch(out, /Me, myself|Other repo|a shell/);
  });
  test('leaves out whichever terminal it runs in', () => {
    const out = brief({ HC_TERMINAL_ID: 't2' });
    assert.match(out, /Me, myself/);
    assert.doesNotMatch(out, /Build the queue view/);
  });
  test('says so when not inside hc', () => {
    assert.match(brief({}), /\(not running inside hc\)/);
  });
  test('says so when it is the only agent', () => {
    const all = readFileSync(TERMINALS, 'utf8');
    writeFileSync(TERMINALS, JSON.stringify([terminal('t1', ROOT)]));
    try { assert.match(brief({ HC_TERMINAL_ID: 't1' }), /you're the only agent here/); }
    finally { writeFileSync(TERMINALS, all); }
  });
});
describe('session brief: live plans', () => {
  const plans = (files) => {
    const repo = fixtureScratch('repo-brief');
    after(() => rmSync(repo, { recursive: true, force: true }));
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, env: noGit() });
    const hooks = relative(ROOT, dirname(BRIEF));
    cpSync(dirname(BRIEF), join(repo, hooks), { recursive: true });
    mkdirSync(join(repo, 'docs', 'plans'), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(repo, 'docs', 'plans', name), text);
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !/^(?:HC_|HERDR_)/u.test(key)));
    const result = spawnSync('bash', [join(repo, hooks, 'session-brief.sh')], { encoding: 'utf8', env: clean, input: '' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split('-- live plans')[1].split('-- latest journal')[0];
  };
  test('shows a quoted bold State line, a plain one, and an old Status line', () => {
    const out = plans({
      'opus-2026-11-07-a.md': '# A\n\n> Written by: Claude\n\n> **State:** ready for review, 2026-11-07.\n\nStatus: not this one\n',
      'opus-2026-11-07-b.md': '# B\n\nState: draft, parked, 2026-11-07: for December.\n',
      'opus-2026-11-04-old.md': '# Old\n\nStatus: in progress 2026-11-04\n',
      'README.md': '# Plans\n\n> **State:** living index.\n',
    });
    assert.match(out, /docs\/plans\/opus-2026-11-07-a\.md {2}\(State: ready for review, 2026-11-07\.\)/);
    assert.match(out, /docs\/plans\/opus-2026-11-07-b\.md {2}\(State: draft, parked, 2026-11-07: for December\.\)/);
    assert.match(out, /docs\/plans\/opus-2026-11-04-old\.md {2}\(Status: in progress 2026-11-04\)/);
    assert.doesNotMatch(out, /README|not this one/);
  });
  test('a plan with no state line is listed bare', () => {
    assert.match(plans({ 'opus-2026-11-07-c.md': '# C\n\nbody\n' }), /docs\/plans\/opus-2026-11-07-c\.md\n/);
  });
});

// K4: the brief lands in every session's context, so it stays within
// 40 lines (J273): 5 asks, 5 plans, 4 journal lines, 3 of the rest.
describe('session brief: line cap', () => {
  test('a busy repo still gets at most 40 lines, each cut section saying so', () => {
    const repo = realpathSync(fixtureScratch('repo-brief'));
    after(() => rmSync(repo, { recursive: true, force: true }));
    const env = sandboxEnv();
    const git = (...args) => assert.equal(spawnSync('git', args, { cwd: repo, env }).status, 0, args.join(' '));
    const write = (path, text) => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    };
    git('init', '-q', '-b', 'main');
    const hooks = relative(ROOT, dirname(BRIEF));
    cpSync(dirname(BRIEF), join(repo, hooks), { recursive: true });
    write('src/scripts/.kit/asks.mjs', readFileSync(join(ROOT, 'src', 'scripts', '.kit', 'asks.mjs'), 'utf8'));
    for (let i = 1; i <= 8; i++) write(`docs/tasks/asks/A${i}.md`, `# A${i}\n\n**Status:** open (2026-11-11)\n**Ask:** ask ${i}\n`);
    for (let i = 1; i <= 9; i++) write(`docs/plans/opus-2026-11-11-p${i}.md`, `# P${i}\n\n> **State:** in progress, 2026-11-11.\n`);
    write('project/journal/2026-11-11.md', `${Array.from({ length: 10 }, (_, i) => `journal line ${i + 1}`).join('\n')}\n`);
    write('src/scripts/.kit/worktree.mjs', '// the plan-worktree tool\n');
    for (const name of ['leftovers-report', 'lane-live']) write(`src/scripts/.kit/${name}.mjs`, readFileSync(join(ROOT, `src/scripts/.kit/${name}.mjs`), 'utf8'));
    for (let i = 4; i <= 7; i++) write(`tmp/lane-${i}/out.log`, 'x\n');
    write('.gitignore', 'tmp/\n');
    for (let i = 1; i <= 3; i++) write(`tmp/lane-${i}/out.log`, 'x\n');
    write('tmp/.disk-line', `${40 * 1024 * 1024} 2 ${Math.floor(Date.now() / 1000)}\n`);
    git('add', '.');
    for (let i = 1; i <= 10; i++) git('commit', '-q', '--allow-empty', '-m', `commit ${i}`);
    for (let i = 1; i <= 5; i++) git('branch', `stray-${i}`);
    for (let i = 1; i <= 6; i++) write(`dirty-${i}.txt`, 'x\n');
    const saved = readFileSync(TERMINALS, 'utf8');
    writeFileSync(TERMINALS, JSON.stringify(Array.from({ length: 7 }, (_, i) => terminal(`t${i}`, repo, { msg: `Peer ${i}` }))));
    after(() => writeFileSync(TERMINALS, saved));
    const result = spawnSync('bash', [join(repo, hooks, 'session-brief.sh')], { encoding: 'utf8', input: '', env: { ...env, HC_TERMINAL_ID: 't0', PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(result.status, 0, result.stderr);
    const out = result.stdout;
    const lines = out.trimEnd().split('\n').length;
    assert.match(out, /left lying around \(manual audit only\)/);
    assert.match(out, /unknown.*lane-1/);
    assert.ok(lines <= 40, `${lines} lines:\n${out}`);
    assert.match(out, /git hooks are OFF/);
    assert.match(out, /-- other agents in this repo \(hc\), first 3 of 6 --\n(  t[1-6] .*\n){3}  They share this checkout/);
    assert.match(out, /-- asks still open \(.*\), first 5 of 8 --\n(  A[1-5] \|.*\n){5}-- live plans/);
    assert.match(out, /-- live plans \(docs\/plans-<name>\/\), first 5 of 9 --\n( {2}docs\/plans\/opus-2026-11-11-p[1-5]\.md {2}\(State: in progress, 2026-11-11\.\)\n){5}-- latest journal/);
    assert.match(out, /-- latest journal: project\/journal\/2026-11-11\.md \(last lines\) --\n( {4}journal line (9|10)\n){2}-- main only/);
    assert.match(out, /( {2}!! branch stray-[1-3]\n){3} {2}!! Not main-only \(5 in all\)/);
    assert.match(out, /-- uncommitted in this checkout .*, first 2 of 6 --/);
    assert.match(out, /-- recent commits --\n {2}[0-9a-f]+ commit 10\n/);
    assert.match(out, /^-- \.\/tmp is 40\.0 GiB in 7 folders; 2 over 3 days; 7 without an owner .* !! over 30 GiB/m);
  });
  // The guard for the fixture's git (sandboxEnv): a hook's GIT_DIR and GIT_INDEX_FILE never reach it, and its commits
  // start no auto maintenance, which Git 2.54 runs after every commit unless told not to.
  test('the fixture git ignores a hook\'s GIT_DIR and starts no auto maintenance', () => {
    const repo = realpathSync(fixtureScratch('repo-brief-git'));
    after(() => rmSync(repo, { recursive: true, force: true }));
    const leak = { GIT_DIR: join(repo, 'leaked.git'), GIT_INDEX_FILE: join(repo, 'leaked-index') };
    const saved = Object.fromEntries(Object.keys(leak).map((key) => [key, process.env[key]]));
    Object.assign(process.env, leak);
    try {
      const trace = join(repo, 'trace.json');
      const env = { ...sandboxEnv(), GIT_TRACE2_EVENT: trace };
      for (const args of [['init', '-q', '-b', 'main'], ['commit', '-q', '--allow-empty', '-m', 'one']]) {
        const ran = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
        assert.equal(ran.status, 0, `${args.join(' ')}: ${ran.error?.message ?? ran.stderr}`);
      }
      assert.equal(existsSync(leak.GIT_DIR), false);
      assert.equal(existsSync(leak.GIT_INDEX_FILE), false);
      const started = readFileSync(trace, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((event) => event.event === 'start').map((event) => event.argv.slice(1).join(' '));
      assert.ok(started.some((command) => command.startsWith('commit')), started.join('\n'));
      assert.deepEqual(started.filter((command) => /^(?:maintenance|gc|repack)\b/u.test(command)), []);
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) Reflect.deleteProperty(process.env, key);
        else process.env[key] = value;
      }
    }
  });
});

// REPO-DISK DK7: one ./tmp line (size, folders, folders over 3 days,
// folders without an owner) and a warning over 30 GiB. The size walk
// runs off the brief's hot path; WS_TMP_MEASURE=sync runs it inline and
// WS_TMP_FAKE_KIB stands in for du's total.
describe('session brief: ./tmp line', () => {
  const GIB = 1024 * 1024;
  const repoWithTmp = ({ folders = true } = {}) => {
    const repo = realpathSync(fixtureScratch('repo-brief-tmp'));
    after(() => rmSync(repo, { recursive: true, force: true }));
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo, env: noGit() });
    const hooks = relative(ROOT, dirname(BRIEF));
    cpSync(dirname(BRIEF), join(repo, hooks), { recursive: true });
    const old = new Date(Date.now() - 5 * 24 * 3600 * 1000);
    const folder = (name, { owner = false, keep = false, stale = false } = {}) => {
      const dir = join(repo, 'tmp', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'build.log'), 'x'.repeat(4096));
      if (owner) writeFileSync(join(dir, '.owner'), 'session s1\n');
      if (keep) writeFileSync(join(dir, '.keep'), 'kept for DK7 test\n');
      if (stale) for (const path of [join(dir, 'build.log'), join(dir, '.owner'), join(dir, '.keep'), dir]) {
        try { utimesSync(path, old, old); } catch { /* absent */ }
      }
    };
    if (!folders) return { repo, hooks };
    folder('fresh-owned', { owner: true });
    folder('fresh-bare');
    folder('old-bare', { stale: true });
    folder('old-kept', { owner: true, keep: true, stale: true });
    return { repo, hooks };
  };
  const run = ({ repo, hooks }, env = {}) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !key.startsWith('WS_TMP_') && !IDENTITY.test(key)));
    const started = Date.now();
    const result = spawnSync('bash', [join(repo, hooks, 'session-brief.sh')], { encoding: 'utf8', env: { ...clean, ...env }, input: '', timeout: 20_000 });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return { out: result.stdout, ms: Date.now() - started };
  };

  test('measured inline: size, folders, over 3 days (not .keep), without an owner', () => {
    const { out } = run(repoWithTmp(), { WS_TMP_MEASURE: 'sync' });
    assert.match(out, /^-- \.\/tmp is 0\.0 GiB in 4 folders; 1 over 3 days; 2 without an owner \(size and age measured 0 min ago\) --$/m);
    assert.doesNotMatch(out, /over 30 GiB/);
  });
  test('over 30 GiB (fake size) warns', () => {
    const { out } = run(repoWithTmp(), { WS_TMP_MEASURE: 'sync', WS_TMP_FAKE_KIB: String(31 * GIB) });
    assert.match(out, /^-- \.\/tmp is 31\.0 GiB in 4 folders; 1 over 3 days; 2 without an owner \(size and age measured 0 min ago\) -- !! over 30 GiB: delete your finished folders/m);
  });
  test('a fresh measurement is read, not redone', () => {
    const fixture = repoWithTmp();
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(join(fixture.repo, 'tmp', '.disk-line'), `${40 * GIB} 3 ${now - 600}\n`);
    const { out } = run(fixture);
    assert.match(out, /^-- \.\/tmp is 40\.0 GiB in 4 folders; 3 over 3 days; 2 without an owner \(size and age measured 10 min ago\) -- !! over 30 GiB: delete your finished folders/m);
    assert.equal(readFileSync(join(fixture.repo, 'tmp', '.disk-line'), 'utf8'), `${40 * GIB} 3 ${now - 600}\n`);
  });
  test('no measurement yet: the brief returns at once and a background walk writes one', async () => {
    const fixture = repoWithTmp();
    const { out, ms } = run(fixture, { WS_TMP_FAKE_KIB: String(2 * GIB) });
    assert.match(out, /^-- \.\/tmp has 4 folders; 2 without an owner; size measuring now, the next session shows it --$/m);
    assert.ok(ms < 5000, `brief took ${ms} ms`);
    const line = join(fixture.repo, 'tmp', '.disk-line');
    for (let i = 0; i < 100 && !existsSync(line); i++) await new Promise((done) => setTimeout(done, 100));
    assert.match(readFileSync(line, 'utf8'), new RegExp(`^${2 * GIB} 1 \\d+\\n$`));
    assert.match(run(fixture).out, /^-- \.\/tmp is 2\.0 GiB in 4 folders; 1 over 3 days; 2 without an owner \(size and age measured 0 min ago\) --$/m);
  });
  test('a garbled or octal-looking measurement is measured again, quietly', async () => {
    for (const garbled of ['not a measurement\n', '0899 1 0899\n']) {
      const fixture = repoWithTmp();
      const line = join(fixture.repo, 'tmp', '.disk-line');
      writeFileSync(line, garbled);
      assert.match(run(fixture, { WS_TMP_FAKE_KIB: String(GIB) }).out, /size measuring now/);
      for (let i = 0; i < 100 && !readFileSync(line, 'utf8').startsWith(`${GIB} `); i++) await new Promise((done) => setTimeout(done, 100));
      assert.match(readFileSync(line, 'utf8'), new RegExp(`^${GIB} 1 \\d+\\n$`));
    }
  });
  test('a stray file alone in ./tmp is still measured', () => {
    const fixture = repoWithTmp({ folders: false });
    mkdirSync(join(fixture.repo, 'tmp'));
    writeFileSync(join(fixture.repo, 'tmp', 'core.123'), 'x');
    assert.match(run(fixture, { WS_TMP_MEASURE: 'sync', WS_TMP_FAKE_KIB: String(40 * GIB) }).out, /^-- \.\/tmp is 40\.0 GiB in 0 folders; 0 over 3 days; 0 without an owner .* !! over 30 GiB/m);
  });
  test('nothing in ./tmp: says so in one line', () => {
    assert.match(run(repoWithTmp({ folders: false })).out, /^-- \.\/tmp is empty --$/m);
  });
});

describe('session brief: last 10 decisions from meta', () => {
  const run = (env) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !/^(?:HC_|HERDR_)/u.test(key) && key !== 'WS_META_DIR'));
    const result = spawnSync('bash', [BRIEF], { input: '', encoding: 'utf8', env: { ...clean, ...env } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  test('prints meta\'s brief-decisions.sh lines right after the header, at most 11', () => {
    const meta = fixtureScratch('fake-meta');
    after(() => rmSync(meta, { recursive: true, force: true }));
    mkdirSync(join(meta, 'scripts'), { recursive: true }); // script-paths: meta's own scripts/, not this repo's
    const lines = ['== Last 10 decisions (meta abc1234, 2026-11-16 09:00 Cancún; full text: x) ==', ...Array.from({ length: 12 }, (_, i) => `  J${400 - i} Decision ${400 - i}`)];
    writeFileSync(join(meta, 'scripts', 'brief-decisions.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' ${lines.map((line) => `'${line}'`).join(' ')}\n`); // script-paths: meta's
    const out = run({ WS_META_DIR: meta });
    const at = out.indexOf('== Last 10 decisions');
    assert.ok(at > 0 && at < out.indexOf('-- other agents'), out);
    assert.deepEqual(out.slice(at).split('\n').slice(0, 12), [...lines.slice(0, 11), '-- other agents in this repo (hc) --']);
  });
  test('no meta checkout there, no decision lines', () => {
    assert.doesNotMatch(run({ WS_META_DIR: join(ROOT, 'no-such-meta') }), /Last 10 decisions/);
  });
});

// Meta QA 11-25 row 29: a hook test's temp-repo `git init` that inherits the commit hook's GIT_DIR re-inits the real
// checkout (it wrote core.bare=true into engine's shared config once). Every one passes its own env.
describe('hook tests: temp repos never see the hook\'s git env', () => {
  test('every git init in .githooks and src/test tests passes an env', () => {
    const files = spawnSync('git', ['-C', ROOT, 'ls-files', '.githooks/*.test.mjs', 'src/test/*.test.mjs', 'src/test/.kit/*.test.mjs'], { encoding: 'utf8', env: noGit() }).stdout.split('\n').filter(Boolean);
    const bare = files.flatMap(file => readFileSync(join(ROOT, file), 'utf8').split('\n')
      .flatMap((line, at) => /spawnSync\(\s*'git',\s*\[\s*'init'/u.test(line) && !/\benv\s*:/u.test(line) ? [`${file}:${String(at + 1)}`] : []));
    assert.deepEqual(bare, []);
  });
});
