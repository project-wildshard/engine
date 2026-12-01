// Meta ONBOARDING ON10 in the kit (ON6): pre-commit reads meta's PEOPLE.md and refuses a new decision in this repo's
// sagas by someone who may not decide here. Zed stands in for a second person; nothing here names a real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { deciderOf, deciderProblems, mayDecide, readPeople, repoName, stageOf } from './decider.mjs';
import { ok, sandbox } from './test-helpers.mjs';

const PEOPLE_MD = (stage, owns = 'sharddev') => [
  '| Name | Folder | Git emails | GitHub |',
  '|---|---|---|---|',
  '| Jake | `jake` | `jake@example.com` | `jake-gh` |',
  '| Zed | `zed` | `zed@example.com` | `zed-gh` |',
  '',
  '## Jake',
  '',
  '- **Decides:** everything.',
  '',
  '## Zed',
  '',
  `- **Stage:** ${stage}. **Owns:** \`${owns}\`.`,
  '',
  '## Not people',
].join('\n');
const ledger = (...rows) => ['# Decisions', '', '| # | Decision |', '|---|---|', ...rows, ''].join('\n');

test('decider: a stage 2 owner decides in the repo he owns, a co-lead and Jake anywhere, nobody and stage 1 nowhere', () => {
  const before = [ledger('| J1 | **Old** (Jake, 2026-11-01) |')];
  const by = (name) => [ledger('| J1 | **Old** (Jake, 2026-11-01) |', `| J2 | **Tiles stay small** (${name}, 2026-12-01): *"words"*. |`)];
  assert.equal(deciderOf('**Tiles stay small** (Zed, 2026-12-01): words'), 'Zed');
  assert.equal(deciderOf('no bold title (Zed, 2026-12-01)'), '');
  assert.deepEqual(stageOf(PEOPLE_MD(2), 'Zed'), { stage: 2, owns: ['sharddev'] });
  assert.deepEqual(deciderProblems(PEOPLE_MD(2), 'sharddev', before, by('Zed')), []);
  assert.match(deciderProblems(PEOPLE_MD(2), 'engine', before, by('Zed'))[0], /^J2 Zed is at stage 2 in meta's docs\/flow\/PEOPLE\.md, so decides in the sagas of sharddev until stage 3, not in engine's sagas/u);
  assert.equal(deciderProblems(PEOPLE_MD(1), 'sharddev', before, by('Zed')).length, 1, 'stage 1 owns no saga yet');
  assert.deepEqual(deciderProblems(PEOPLE_MD(3), 'engine', before, by('Zed')), [], 'a co-lead decides anywhere');
  assert.deepEqual(deciderProblems(PEOPLE_MD(1), 'engine', before, by('Jake')), [], 'Jake decides anywhere');
  assert.match(deciderProblems(PEOPLE_MD(3), 'engine', before, by('Nobody'))[0], /^J2 names no one in meta's docs\/flow\/PEOPLE\.md/u);
  assert.deepEqual(deciderProblems(PEOPLE_MD(1), 'engine', by('Zed'), by('Zed')), [], 'a row already in the ledger passes');
  assert.equal(mayDecide(PEOPLE_MD(2), 'zed', 'sharddev'), '', 'names match without case');
});

test('decider: PEOPLE.md comes from $WILDSHARD_META, else the meta checkout beside the org folder; none skips', () => {
  const games = mkdtempSync(join(tmpdir(), 'decider-games-'));
  try {
    const repo = join(games, 'org', 'sharddev');
    mkdirSync(repo, { recursive: true });
    assert.equal(readPeople(repo, {}), null);
    mkdirSync(join(games, 'project-wildshard-meta', 'docs', 'flow'), { recursive: true });
    writeFileSync(join(games, 'project-wildshard-meta', 'docs', 'flow', 'PEOPLE.md'), PEOPLE_MD(2));
    assert.equal(readPeople(repo, {}), PEOPLE_MD(2));
    mkdirSync(join(games, 'elsewhere', 'docs', 'flow'), { recursive: true });
    writeFileSync(join(games, 'elsewhere', 'docs', 'flow', 'PEOPLE.md'), PEOPLE_MD(3));
    assert.equal(readPeople(repo, { WILDSHARD_META: join(games, 'elsewhere') }), PEOPLE_MD(3));
    assert.equal(repoName(repo), 'sharddev');
  } finally {
    rmSync(games, { recursive: true, force: true });
  }
});

test('decider: the real pre-commit refuses a stage 1 decision in a saga, passes Jake\'s and ALLOW_DECIDER=1', () => {
  const box = sandbox();
  const meta = mkdtempSync(join(tmpdir(), 'decider-meta-'));
  try {
    mkdirSync(join(meta, 'docs', 'flow'), { recursive: true });
    const people = (stage) => writeFileSync(join(meta, 'docs', 'flow', 'PEOPLE.md'), PEOPLE_MD(stage, basename(box.root)));
    people(1);
    const env = { WILDSHARD_META: meta };
    const LEDGER = 'docs/plans-zed/B-SAGA/decisions/J001-J050.md';
    let out = box.commit({ [LEDGER]: ledger('| J1 | **Ours** (Jake, 2026-12-01) |') }, ok('docs(saga): a decision'), { env });
    assert.equal(out.status, 0, out.stderr);
    out = box.commit({ [LEDGER]: ledger('| J1 | **Ours** (Jake, 2026-12-01) |', '| J2 | **Mine** (Zed, 2026-12-01) |') }, ok('docs(saga): a decision'), { env });
    assert.notEqual(out.status, 0);
    assert.match(out.stderr, /J2 Zed is at stage 1 in meta's docs\/flow\/PEOPLE\.md, so decides in their own zone and plans until stage 3/u);
    out = box.commit({ [LEDGER]: ledger('| J1 | **Ours** (Jake, 2026-12-01) |', '| J2 | **Mine** (Zed, 2026-12-01) |') }, ok('docs(saga): a decision'), { env: { ...env, ALLOW_DECIDER: '1' } });
    assert.equal(out.status, 0, out.stderr);
    people(2);
    out = box.commit({ [LEDGER]: ledger('| J1 | **Ours** (Jake, 2026-12-01) |', '| J2 | **Mine** (Zed, 2026-12-01) |', '| J3 | **Again** (Zed, 2026-12-02) |') }, ok('docs(saga): a decision'), { env });
    assert.equal(out.status, 0, `a stage 2 owner decides in the repo he owns: ${out.stderr}`);
  } finally {
    rmSync(meta, { recursive: true, force: true });
  }
});
