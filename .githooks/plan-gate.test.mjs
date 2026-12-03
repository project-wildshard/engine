// The plan gate in pre-commit: a NEW plan is in meta docs/flow/PLANS.md's format (.githooks/plans.mjs, meta
// PLAN-FORMAT PFV4: a State line that leads with a state, rows in a | Row | Work | Done when | State | table, no hand
// Progress line) and has a [0review-]<date>-<model>-<slug>-PLAN.md name (A31). A plan in the format stays in it; a
// plan in an older shape may be edited but gains no older-shape row. Commits here
// are real pathspec commits (`git commit -- <paths>`), the way agents
// commit in a shared checkout: the hooks then read git's private index.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { WIDTH, findLong } from '../src/scripts/.kit/md-wrap.mjs';
import { ok, sandbox } from './test-helpers.mjs';

const MSG = ok('docs(plans): add a plan');
const JOURNAL = 'project/journal/2026-11-04.md';
const ROWS = '## Rows\n\n| Row | Work | Done when | State |\n|---|---|---|---|\n| QV1 | **Build it** | it runs | open |\n';
const plan = (state) => `# Queue view\n\n> Written by: Claude\n\n${state}\n\n${ROWS}`;
const REFUSED = /plans follow one format/;

/** Write and add the files, then commit only them by pathspec (a private index). */
function pathspecCommit(box, files, { journal = true, env = {}, message = MSG } = {}) {
  const all = { ...files, ...(journal ? { [JOURNAL]: `- ${Object.keys(files).join(', ')}\n` } : {}) };
  for (const [path, content] of Object.entries(all)) box.write(path, content);
  box.git(['add', '--', ...Object.keys(all)]);
  return box.git(['commit', '-q', '-m', message, '--', ...Object.keys(all)], env);
}

describe('plan gate', () => {
  test('accepts > **State:** ready for review, 2026-11-07. with a model-date name', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-queue-view-PLAN.md': plan('> **State:** ready for review, 2026-11-07.') });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /name it/);
  });
  for (const state of ['draft, 2026-11-07.', 'draft, parked, 2026-11-07: for review in December.', 'in progress, approved 2026-11-07.', 'held, 2026-11-07: waits on A3.', 'done, 2026-11-07.']) {
    test(`accepts the state "${state.split(',')[0]}"`, () => {
      const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan(`> **State:** ${state}`) });
      assert.equal(result.status, 0, result.stderr);
    });
  }
  test('accepts the plain, bold and backticked State forms', () => {
    for (const line of ['State: draft 2026-11-04', '**State:** `in progress` 2026-11-04']) {
      assert.equal(pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan(line) }).status, 0, line);
    }
  });
  test('blocks a new plan whose State leads with no state', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan('> **State:** agreed in brainstorm') });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /plans follow one format[\s\S]*2026-11-04-opus-a-PLAN\.md:\d+: the State line leads with one of: draft, ready for review/);
  });
  test('blocks a new plan with no State line at all', () => {
    assert.notEqual(pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': '# A\n\nbody\n' }).status, 0);
  });
  test('blocks a new plan on the retired Status vocabulary', () => {
    for (const line of ['Status: draft 2026-11-04', '**Status:** in progress', '> **State:** blocked on Jake', '> **State:** finished']) {
      const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan(line) });
      assert.notEqual(result.status, 0, line);
      assert.match(result.stderr, REFUSED, line);
    }
  });
  test('blocks a new plan without the date-model-slug-PLAN name (A31)', () => {
    for (const path of ['docs/plans/queue-view.md', 'docs/plans/opus-2026-11-04-queue-view.md', 'docs/plans/queue-view-PLAN.md', 'docs/plans/2026-11-04-opus-queue-view-plan.md']) {
      const result = pathspecCommit(sandbox(), { [path]: plan('> **State:** draft, 2026-11-04.') });
      assert.notEqual(result.status, 0, path);
      assert.match(result.stderr, /plan's file name has one shape[\s\S]*name it \[0review-\]<YYYY-MM-DD>-<model>-<slug>-PLAN\.md/, path);
    }
  });
  test('accepts a 0review- draft name', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/0review-2026-11-04-opus-queue-view-PLAN.md': plan('> **State:** draft, 2026-11-04.') });
    assert.equal(result.status, 0, result.stderr);
  });
  test('judges plans in a saga folder too: by -plan.md or by a State line', () => {
    for (const path of ['docs/plans-jake/X-SAGA/opus-2026-12-01-three-views.md', 'docs/plans-jake/X-SAGA/audio-mini-plan.md']) {
      const result = pathspecCommit(sandbox(), { [path]: plan('> **State:** ready for review, 2026-12-01.') });
      assert.notEqual(result.status, 0, path);
      assert.match(result.stderr, /name it/, path);
    }
    const good = pathspecCommit(sandbox(), { 'docs/plans-jake/X-SAGA/2026-12-01-opus-three-views-PLAN.md': plan('> **State:** ready for review, 2026-12-01.') });
    assert.equal(good.status, 0, good.stderr);
  });
  test('saga notes, support files, READMEs and saga pointers are not plans', () => {
    const result = pathspecCommit(sandbox(), {
      'docs/plans-jake/X-SAGA/OPEN-QUESTIONS.md': '# Open questions\n\n- one\n',
      'docs/plans-jake/X-SAGA/support/media/lane-plan.md': '> **State:** notes\n',
      'docs/plans-jake/X-SAGA/README.md': '# X\n',
    });
    assert.equal(result.status, 0, result.stderr);
  });
  test('a rename to a bad name is refused; a rename to a good one passes', () => {
    const box = sandbox();
    assert.equal(pathspecCommit(box, { 'docs/plans-jake/X-SAGA/2026-12-01-opus-a-PLAN.md': plan('> **State:** draft, 2026-12-01.') }).status, 0);
    box.git(['mv', 'docs/plans-jake/X-SAGA/2026-12-01-opus-a-PLAN.md', 'docs/plans-jake/X-SAGA/opus-a.md']);
    box.write(JOURNAL, '- rename\n');
    box.git(['add', '--', JOURNAL]);
    const renamed = box.git(['commit', '-q', '-m', ok('docs(plans): rename'), '--', 'docs/plans-jake/X-SAGA/2026-12-01-opus-a-PLAN.md', 'docs/plans-jake/X-SAGA/opus-a.md', JOURNAL]);
    assert.notEqual(renamed.status, 0);
    assert.match(renamed.stderr, /X-SAGA\/opus-a\.md: name it/);
    box.git(['mv', 'docs/plans-jake/X-SAGA/opus-a.md', 'docs/plans-jake/X-SAGA/2026-12-01-opus-b-PLAN.md']);
    const good = box.git(['commit', '-q', '-m', ok('docs(plans): rename'), '--', 'docs/plans-jake/X-SAGA/2026-12-01-opus-a-PLAN.md', 'docs/plans-jake/X-SAGA/2026-12-01-opus-b-PLAN.md', JOURNAL]);
    assert.equal(good.status, 0, good.stderr);
  });
  test('ALLOW_PLAN_NAME=1 lets a misnamed plan through', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/queue-view.md': plan('> **State:** draft, 2026-11-04.') }, { env: { ALLOW_PLAN_NAME: '1' }, message: ok('docs(plans): add a plan', 'ALLOW_PLAN_NAME=1: this test proves the escape hatch.') });
    assert.equal(result.status, 0, result.stderr);
  });
  test('editing an existing plan never trips the gate, an old Status line included', () => {
    const box = sandbox();
    // A plan from before K2: committed with no hooks, as history holds it.
    box.write('docs/plans/old.md', plan('Status: draft 2026-11-04'));
    box.git(['add', '--', 'docs/plans/old.md']);
    assert.equal(box.git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', MSG, '--', 'docs/plans/old.md']).status, 0);
    const result = pathspecCommit(box, { 'docs/plans/old.md': plan('Status: agreed somewhere'), 'note.txt': 'n\n' });
    assert.equal(result.status, 0, result.stderr);
  });
  test('a pathspec commit judges only its own new plan, not one staged beside it', () => {
    const box = sandbox();
    box.write('docs/plans/2026-11-04-opus-theirs-PLAN.md', plan('no state yet'));
    box.git(['add', '--', 'docs/plans/2026-11-04-opus-theirs-PLAN.md']);
    const result = pathspecCommit(box, { 'docs/plans/2026-11-04-opus-mine-PLAN.md': plan('> **State:** ready for review, 2026-11-07.') });
    assert.equal(result.status, 0, result.stderr);
  });
  test('refuses a new plan whose rows are a checklist, naming the line and the PLANS.md section', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': '# A\n\n> **State:** draft, 2026-12-02.\n\n## Rows\n\n- [ ] **A1 Build it.**\n' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /plans follow one format[\s\S]*2026-12-02-opus-a-PLAN\.md:7: a checklist item is a row in the old shape[\s\S]*PLANS\.md §Rows and progress[\s\S]*plans-cli\.mjs --fix --write/);
  });
  test('refuses a new plan with a hand Progress line or a bad State cell', () => {
    const progress = pathspecCommit(sandbox(), { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': plan('> **State:** draft, 2026-12-02.\n>\n> **Progress:** 0 of 1') });
    assert.match(progress.stderr, /a hand-written Progress line/);
    const cell = pathspecCommit(sandbox(), { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': plan('> **State:** draft, 2026-12-02.').replace('| open |', '| shipped |') });
    assert.match(cell.stderr, /a State cell leads with open, done <sha>/);
  });
  const legacy = (box, path, text) => {
    // A plan from before PLAN-FORMAT: committed with no hooks, as history holds it.
    box.write(path, text);
    box.git(['add', '--', path]);
    assert.equal(box.git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', MSG, '--', path]).status, 0);
  };
  const OLD = '# Old\n\n> **State:** in progress, 2026-11-20.\n\n## Rows\n\n- [x] **O1 Build it.**\n- [ ] **O2 Ship it.**\n';
  test('accepts an edit to a plan in an older shape: ticking a row, rewording, renaming', () => {
    const box = sandbox();
    legacy(box, 'docs/plans-jake/0review-2026-11-20-opus-old-PLAN.md', OLD);
    const ticked = pathspecCommit(box, { 'docs/plans-jake/0review-2026-11-20-opus-old-PLAN.md': OLD.replace('- [ ] **O2', '- [x] **O2') });
    assert.equal(ticked.status, 0, ticked.stderr);
    box.git(['mv', 'docs/plans-jake/0review-2026-11-20-opus-old-PLAN.md', 'docs/plans-jake/2026-11-20-opus-old-PLAN.md']);
    box.write(JOURNAL, '- approve\n');
    box.git(['add', '--', JOURNAL]);
    const renamed = box.git(['commit', '-q', '-m', ok('docs(plans): approve'), '--', 'docs/plans-jake/0review-2026-11-20-opus-old-PLAN.md', 'docs/plans-jake/2026-11-20-opus-old-PLAN.md', JOURNAL]);
    assert.equal(renamed.status, 0, renamed.stderr);
  });
  test('refuses a new older-shape row in an older plan, and takes it in a rows table', () => {
    const box = sandbox();
    legacy(box, 'docs/plans-jake/2026-11-20-opus-old-PLAN.md', OLD);
    const added = pathspecCommit(box, { 'docs/plans-jake/2026-11-20-opus-old-PLAN.md': `${OLD}- [ ] **O3 Watch it.**\n` });
    assert.notEqual(added.status, 0);
    assert.match(added.stderr, /2026-11-20-opus-old-PLAN\.md:9: a new row in an older shape \(checklist\)/);
    const table = pathspecCommit(box, { 'docs/plans-jake/2026-11-20-opus-old-PLAN.md': `${OLD}\n| Row | Work | Done when | State |\n|---|---|---|---|\n| O3 | **Watch it** | it is watched | open |\n` });
    assert.equal(table.status, 0, table.stderr);
  });
  test('a plan in the format stays in it', () => {
    const box = sandbox();
    assert.equal(pathspecCommit(box, { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': plan('> **State:** draft, 2026-12-02.') }).status, 0);
    const result = pathspecCommit(box, { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': `${plan('> **State:** draft, 2026-12-02.')}\n- [ ] **QV2 More.**\n` });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /a checklist item is a row in the old shape/);
  });
  test('ALLOW_PLAN_FORMAT=1 lets a plan in an older shape through', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans-jake/2026-12-02-opus-a-PLAN.md': OLD }, { env: { ALLOW_PLAN_FORMAT: '1' }, message: ok('docs(plans): add a plan', 'ALLOW_PLAN_FORMAT=1: this test proves the escape hatch.') });
    assert.equal(result.status, 0, result.stderr);
  });
});

// K2 keeps the other index gates exactly as they were: D25's journal,
// the staged asks and the 72-column advisory, under pathspec commits.
describe('plan gate neighbours under pathspec commits', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n') + '\n';
  test('a 30-line plan with no journal entry is refused (D25)', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan('> **State:** draft, 2026-11-07.') + lines(30) }, { journal: false });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no journal entry staged/);
  });
  test('the same plan with its journal entry passes', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan('> **State:** draft, 2026-11-07.') + lines(30) });
    assert.equal(result.status, 0, result.stderr);
  });
  test('a malformed staged ask is refused beside a good plan', (t) => {
    const box = sandbox();
    if (!box.git(['ls-files', '--others', '--', 'src/scripts/.kit/asks.mjs']).stdout.trim()) return t.skip('no ask tooling in this repo');
    const result = pathspecCommit(box, {
      'docs/plans/2026-11-04-opus-a-PLAN.md': plan('> **State:** draft, 2026-11-07.'),
      'docs/tasks/asks/A1.md': '# A1\n\nno status, no ask\n',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /docs\/tasks\/asks\/A1\.md: no \*\*Ask:\*\* line[\s\S]*ask file breaks the rules/);
    const good = pathspecCommit(box, { 'docs/tasks/asks/A1.md': '# A1\n\n**Status:** open (2026-11-04)\n**Ask:** "queue view"\n' });
    assert.equal(good.status, 0, good.stderr);
  });
  test('prose past 72 columns in a new plan is advice, never a refusal', () => {
    const long = `${'word '.repeat(30).trim()}\n`;
    assert.equal(WIDTH, 72);
    assert.equal(findLong(long).length, 1, 'md-wrap still flags it');
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-04-opus-a-PLAN.md': plan('> **State:** draft, 2026-11-07.') + long });
    assert.equal(result.status, 0, result.stderr);
  });
});

// Meta PLANS-BY-PERSON PP8: every person has a plans folder, docs/plans-<name>/. A fixture repo with plans-jake/ and
// plans-adam/ (made-up names for the folder shape, no person's details): new plans in either pass the State gate; once
// a person's folder exists, a new file under the shared docs/plans/ is refused; a repo that has not split keeps it.
describe('plans by person', () => {
  const split = () => {
    const box = sandbox();
    box.write('docs/plans-jake/README.md', '# Jake\n');
    box.git(['add', '--', 'docs/plans-jake/README.md']);
    assert.equal(box.git(['-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', MSG, '--', 'docs/plans-jake/README.md']).status, 0);
    return box;
  };
  test('a new plan in plans-jake/ or plans-adam/ passes with a State, and is refused without one', () => {
    const box = split();
    for (const path of ['docs/plans-jake/2026-11-30-opus-a-PLAN.md', 'docs/plans-adam/0review-2026-11-30-opus-b-PLAN.md']) {
      const result = pathspecCommit(box, { [path]: plan('> **State:** draft, 2026-11-30.') });
      assert.equal(result.status, 0, `${path}: ${result.stderr}`);
      assert.doesNotMatch(result.stderr, /name it/, path);
    }
    const stateless = pathspecCommit(box, { 'docs/plans-adam/2026-11-30-opus-c-PLAN.md': plan('agreed in a chat') });
    assert.notEqual(stateless.status, 0);
    assert.match(stateless.stderr, /plans follow one format[\s\S]*plans-adam\/2026-11-30-opus-c-PLAN\.md:\d+: a plan needs a State line/);
  });
  test('after the split a new file under docs/plans/ is refused, naming the person\'s folder; ALLOW_SHARED_PLANS=1 passes', () => {
    const box = split();
    const result = pathspecCommit(box, { 'docs/plans/2026-11-30-opus-late-PLAN.md': plan('> **State:** draft, 2026-11-30.') });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /plans are split by person[\s\S]*docs\/plans\/2026-11-30-opus-late-PLAN\.md: write it in your own docs\/plans-<you>\/[\s\S]*ALLOW_SHARED_PLANS=1/);
    const hatch = pathspecCommit(box, { 'docs/plans/2026-11-30-opus-late-PLAN.md': plan('> **State:** draft, 2026-11-30.') }, { env: { ALLOW_SHARED_PLANS: '1' }, message: ok('docs(plans): add a shared plan', 'ALLOW_SHARED_PLANS=1: this test proves the escape hatch.') });
    assert.equal(hatch.status, 0, hatch.stderr);
  });
  test('before the split, docs/plans/ takes new plans as it always did', () => {
    const result = pathspecCommit(sandbox(), { 'docs/plans/2026-11-30-opus-early-PLAN.md': plan('> **State:** draft, 2026-11-30.') });
    assert.equal(result.status, 0, result.stderr);
  });
});
