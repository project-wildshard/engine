// pre-commit: check what THIS commit will contain (the index git is
// about to write, including the private index of a pathspec commit).
//   0. HEAD is main in the canonical checkout, plan/<slug> in
//      .worktrees/<slug> (D27, J221, J240; ALLOW_BRANCH=1).
//   1. Print the staged set, so a file swept in from another agent's
//      work in this shared checkout is loud.
//   2. `git diff --cached --check`: whitespace errors, conflict markers.
//   3. Per staged blob: 25 MB cap, credential scan, bash / module syntax.
//   4. Journal: 30+ changed lines need a project/journal/*.md entry
//      staged (D25; SKIP_JOURNAL=1).
//   5. Staged ask files pass src/scripts/.kit/asks.mjs check.
//   5a. Staged plans follow meta docs/flow/PLANS.md (plans.mjs gateProblems;
//       ALLOW_PLAN_FORMAT=1) and a new plan's name follows plan-name.mjs.
//   5b. A new decision in a saga's decisions/ names who made it, someone
//      meta's PEOPLE.md lets decide in this repo (decider.mjs; meta ONBOARDING
//      ON10; ALLOW_DECIDER=1).
//   6. Touching .githooks/, .agents/hooks/ (or the old .claude/hooks/) or
//      src/scripts/.kit/ runs the hook suite, the agent hook tests with it.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DECISIONS_FILE, deciderProblems, readPeople, repoName } from './decider.mjs';
import { blobSizes, checkBlob, git, peers, planWorktreeSlug, printPeers, rebaseHeadName, report } from './lib.mjs';
import { badPlanNames } from './plan-name.mjs';
import { gateProblems } from './plans.mjs';

// 0. Main only (D27), relaxed by J221/J240 (DEV-SPEED DS6): the canonical
//    checkout commits on `main` only; a linked worktree commits only when
//    it lives at `<canonical>/.worktrees/<slug>` on branch `plan/<slug>`.
//    A rebase (detached HEAD) is fine in either. Bypass: ALLOW_BRANCH=1.
if (process.env.ALLOW_BRANCH !== '1') {
  const branch = spawnSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const rebaseDir = ['rebase-merge', 'rebase-apply'].map((dir) => git(['rev-parse', '--git-path', dir]).trim()).find((dir) => existsSync(dir));
  const rebasing = rebaseDir !== undefined;
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  const linked = git(['rev-parse', '--absolute-git-dir']).trim() !== common;
  const top = git(['rev-parse', '--show-toplevel']).trim();
  const problems = [];
  if (linked) {
    const slug = planWorktreeSlug(top, common);
    if (slug === null) problems.push(`this linked worktree (${top}) is not <repo>/.worktrees/<slug>; make one with git worktree add -b plan/<slug> .worktrees/<slug> origin/main`);
    else {
      const release = /^release-((?:dryrun-)?v\d+\.\d+\.\d+)$/u.exec(slug)?.[1];
      const expected = release === undefined ? `plan/${slug}` : `release/${release}`;
      if (rebasing ? rebaseHeadName(rebaseDir) !== `refs/heads/${expected}` : branch !== expected) {
      const what = rebasing ? `a rebase of ${rebaseHeadName(rebaseDir) ?? 'a detached HEAD'}` : branch ? `branch "${branch}"` : 'detached';
      problems.push(`HEAD is ${what}, not ${expected} (this worktree's branch)`);
      }
    }
  } else if (branch !== 'main' && !rebasing) {
    problems.push(`HEAD is ${branch ? `branch "${branch}"` : 'detached'}, not main; plan work belongs in <repo>/.worktrees/<slug> on plan/<slug>`);
  }
  if (report('commit blocked: main in the canonical checkout, plan/<slug> in .worktrees/<slug> (D27, J221, J240)', problems.length ? [
    ...problems,
    'The canonical checkout commits straight on main, by pathspec.',
  ] : [])) process.exit(1);
}

const changed = git(['diff', '--cached', '--name-status', '-z']).split('\0').filter(Boolean);
const lines = [];
for (let i = 0; i < changed.length; i++) {
  const status = changed[i];
  const paths = status.startsWith('R') || status.startsWith('C') ? [changed[++i], changed[++i]] : [changed[++i]];
  lines.push(`      ${status[0]} ${paths.join(' -> ')}`);
}
console.error('  - staged for THIS commit:');
console.error(lines.length ? lines.join('\n') : '      (nothing)');
printPeers(peers(), 'live in this repo: stage only your own paths');

const whitespace = spawnSync('git', ['diff', '--cached', '--check'], { encoding: 'utf8' });
if (whitespace.status !== 0) {
  report('commit blocked: whitespace errors or conflict markers', [(whitespace.stdout + whitespace.stderr).trim()]);
  process.exit(1);
}

const files = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']).split('\0').filter(Boolean);
const wanted = new Set(files);
const entries = git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean).flatMap((record) => {
  const tab = record.indexOf('\t');
  const path = record.slice(tab + 1);
  if (!wanted.has(path)) return [];
  const [mode, object] = record.slice(0, tab).split(' ');
  return [{ path, object, mode }];
});
const sizes = blobSizes(entries.map((entry) => entry.object));
const problems = entries.flatMap((entry) => checkBlob(entry, sizes.get(entry.object) ?? 0));
if (report('commit blocked', problems)) process.exit(1);

// Ask files (docs/tasks/asks/) follow src/scripts/.kit/asks.mjs's rules. It reads
// the staged blobs through the inherited GIT_INDEX_FILE.
const asksTool = 'src/scripts/.kit/asks.mjs';
if (files.some((path) => /^docs\/tasks\/asks\/[^/]+\.md$/.test(path)) && existsSync(asksTool)) {
  if (spawnSync(process.execPath, [asksTool, 'check'], { stdio: 'inherit' }).status !== 0) process.exit(1);
}

// Plans follow one format, meta docs/flow/PLANS.md (meta PLAN-FORMAT PFV4, Jake 2026-12-02): .githooks/plans.mjs's
// gateProblems, HARD. A new plan at any depth under a plans root is in the format (its State line, its rows table with
// a State column, no hand Progress line); a plan in the format stays in it; a plan still in an older shape may be
// edited or renamed but may not gain an older-shape row. `node .githooks/plans-cli.mjs --fix --write <plan>` converts
// one. Escape hatch, named in the commit body: ALLOW_PLAN_FORMAT=1. It replaces the State-word gate of K2.
// A new plan's file name, at any depth under a plans root and renames included, follows
// .githooks/plan-name.mjs: HARD (A31). Escape hatch: ALLOW_PLAN_NAME=1.
// Skill: .claude/skills/write-plan/.
const addedAll = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=A']).split('\0').filter(Boolean);
// Meta PLANS-BY-PERSON PP8 (Jake, grill 2026-11-29): every person has their own plans folder, docs/plans-<name>/.
// Once a repo has one, a new file under the shared docs/plans/ is refused: it goes in the author's own folder.
const split = git(['ls-files', '-z', '--', 'docs']).split('\0').some((path) => /^docs\/plans-[a-z][a-z0-9]*\//.test(path));
const shared = split ? addedAll.filter((path) => path.startsWith('docs/plans/')) : [];
if (process.env.ALLOW_SHARED_PLANS !== '1' && report('commit blocked: plans are split by person; docs/plans/ takes no new file', [
  ...shared.map((path) => `${path}: write it in your own docs/plans-<you>/ (meta docs/flow/PEOPLE.md names your folder)`),
  ...(shared.length ? ['Escape hatch, named in the commit body: ALLOW_SHARED_PLANS=1.'] : []),
])) process.exit(1);
if (process.env.ALLOW_PLAN_FORMAT !== '1') {
  const status = git(['diff', '--cached', '--name-status', '-z', '-M', '--diff-filter=AMR']).split('\0').filter(Boolean);
  const changes = [];
  for (let at = 0; at < status.length;) {
    const kind = status[at];
    const from = status[at + 1];
    const path = kind.startsWith('R') ? status[at + 2] : from;
    at += kind.startsWith('R') ? 3 : 2;
    if (!/^docs\/plans(?:-[a-z][a-z0-9]*)?\/.+\.md$/.test(path)) continue;
    const before = kind === 'A' ? null : git(['show', `HEAD:${from}`]);
    changes.push({ path, before, after: git(['show', `:${path}`]) });
  }
  const formatProblems = gateProblems(changes);
  if (report('commit blocked: plans follow one format (meta docs/flow/PLANS.md, .githooks/plans.mjs)', [
    ...formatProblems,
    ...(formatProblems.length ? ['Fix: node .githooks/plans-cli.mjs --fix --write <plan>, then read the diff. Escape hatch, named in the commit body: ALLOW_PLAN_FORMAT=1.'] : []),
  ])) process.exit(1);
}
const addedPlans = git(['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A']).split('\0')
  .filter((path) => /^docs\/plans(?:-[a-z][a-z0-9]*)?\/.+\.md$/.test(path))
  .map((path) => ({ path, text: git(['show', `:${path}`]) }));
const misnamed = process.env.ALLOW_PLAN_NAME === '1' ? [] : badPlanNames(addedPlans);
if (report('commit blocked: a new plan\'s file name has one shape (A31, .githooks/plan-name.mjs)', [
  ...misnamed,
  ...(misnamed.length ? ['Rename it (git mv), fix its links, and commit again. Escape hatch, named in the commit body: ALLOW_PLAN_NAME=1.'] : []),
])) process.exit(1);

// Meta ONBOARDING ON10 (with ON6): a new decision in this repo's sagas names who made it, someone meta's PEOPLE.md
// lets decide here (.githooks/decider.mjs). Each decisions/ folder is one saga's ledger; a folder new at this commit
// compares against every ledger at HEAD, so a moved saga's rows are not new. Escape hatch: ALLOW_DECIDER=1.
if (process.env.ALLOW_DECIDER !== '1' && files.some((path) => DECISIONS_FILE.test(path))) {
  const canonical = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim());
  const people = readPeople(canonical);
  if (people !== null) {
    const ledgers = (rev) => {
      const out = new Map();
      const list = rev ? git(['ls-tree', '-r', '--name-only', '-z', rev, '--', 'docs']) : git(['ls-files', '-z', '--', 'docs']);
      for (const path of list.split('\0').filter((one) => DECISIONS_FILE.test(one))) {
        const shown = spawnSync('git', ['show', `${rev ?? ''}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
        if (shown.status === 0) out.set(dirname(path), [...(out.get(dirname(path)) ?? []), shown.stdout]);
      }
      return out;
    };
    const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8' }).status === 0;
    const before = head ? ledgers('HEAD') : new Map();
    const refused = [...ledgers()].flatMap(([folder, now]) => deciderProblems(people, repoName(canonical), before.get(folder) ?? [...before.values()].flat(), now).map((line) => `${folder}: ${line}`));
    if (report('commit blocked: a new decision names someone who may not decide here (meta ONBOARDING ON10)', [
      ...refused,
      ...(refused.length ? ['Write `(<Name>, <date>)` after its bold title; escape hatch, named in the commit body: ALLOW_DECIDER=1.'] : []),
    ])) process.exit(1);
  }
}

// Journal (D25): only a commit of JOURNAL_MIN_LINES or more changed
// lines (added + deleted, journal files excluded, binaries count 0)
// needs a project/journal/ entry.
const JOURNAL_MIN_LINES = 30;
const isJournal = (path) => /^project\/journal\/.+\.md$/.test(path) && !path.endsWith('/README.md');
const changedLines = git(['diff', '--cached', '--numstat', '-z', '--no-renames']).split('\0')
  .map((record) => record.split('\t'))
  .filter(([added, deleted, path]) => path !== undefined && !isJournal(path) && added !== '-' && deleted !== '-')
  .reduce((sum, [added, deleted]) => sum + Number(added) + Number(deleted), 0);
if (process.env.SKIP_JOURNAL !== '1' && changedLines >= JOURNAL_MIN_LINES) {
  if (!files.some(isJournal)) {
    report('commit blocked: no journal entry staged', [
      `This commit changes ${changedLines} lines (${JOURNAL_MIN_LINES}+ needs a journal line, D25).`,
      'Add a line or two to project/journal/YYYY-MM-DD-<topic>.md saying',
      'what this commit does and why (informal; see project/journal/README.md),',
      'stage it, and commit again. Genuinely trivial? SKIP_JOURNAL=1 git commit ...',
    ]);
    process.exit(1);
  }
}

// FAST-RELEASE FR-A4 (J505): a kit-owned file says so in its header ("Kit-owned ... repo-kit ... never in a shard repo").
// In 11-2026 eleven shard repos renamed a word inside publish.yml, publish-cook.yml and publish-shard.mjs by hand; the
// kit's sync then called them diverged, its ci ran red four days and none of the kit's publish fixes reached them. A
// staged edit or delete of a file whose committed copy carries the mark is refused, unless the kit's stamp makes it
// (KIT_STAMP=1, which sync.sh sets). Escape hatch (J381): ALLOW_KIT_EDIT=1, named in the commit body.
const KIT_OWNED = /Kit-owned[^\n]*(?:repo-kit|never in a shard repo)/u;
if (process.env.KIT_STAMP !== '1' && process.env.ALLOW_KIT_EDIT !== '1' && !existsSync('kit.mjs')) {
  const owned = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=MD']).split('\0').filter(Boolean).filter((path) => {
    const committed = spawnSync('git', ['show', `HEAD:${path}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return committed.status === 0 && KIT_OWNED.test(committed.stdout.slice(0, 4096));
  });
  if (report('commit blocked: a kit-owned file is edited in repo-kit, never here (FAST-RELEASE FR-A4)', owned.length ? [
    ...owned.map((path) => `${path}: change repo-kit's copy under files/, then stamp it (sync.sh sets KIT_STAMP=1)`),
    'A real emergency: ALLOW_KIT_EDIT=1, named in the commit body (J381).',
  ] : [])) process.exit(1);
}

if (files.some((path) => /^(\.githooks|\.agents\/hooks|\.claude\/hooks|kit\/scripts|src\/scripts\/\.kit)\//.test(path))) {
  const testsIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).map((name) => `${dir}/${name}`) : []);
  const suite = [...testsIn('.githooks'), ...testsIn('.agents/hooks/test')];
  console.error('  - hooks changed: running node --test .githooks/*.test.mjs .agents/hooks/test/*.test.mjs');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const tests = spawnSync(process.execPath, ['--test', '--test-reporter=dot', ...suite], { encoding: 'utf8', env });
  if (tests.status !== 0) {
    report('commit blocked: hook tests failed', [(tests.stdout + tests.stderr).trim()]);
    process.exit(1);
  }
}
