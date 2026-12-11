import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { assetWaitPolls, archiveAccepted, commandFailure, commandTimeout, stepFailure, trainCut, archiveRefusal, attributionGap, cutTree, fullCommitArgs, treeDirt, writeHold, holdLine, gateInputsMoved, localAttemptDir, heldStagingAttempt, nextAdmission, passedLocalQa, provesNpmNext, releaseCiAdmission, provesReleaseReuse, provesTrainCi, provesTrainSource, retryRead, runFromRest, TRAIN_BESIDE, TRAIN_ORDER, TRAIN_STAGES, watchTrainRun } from '../src/scripts/release-train-proof.mjs';
import { readTimes, stageClock, timesLine } from '../src/scripts/release-times.mjs';
import { createTempRepo } from '../src/test/helpers/git';

const build = 'a'.repeat(40);
const release = 'v0.1.65';
const ci = 44917975773;
const alias = { build, channel: 'staging', serial: 131, deployment: { id: 'candidate-worker' } };
const candidate = {
  build, release, kind: 'candidate', status: 'pass', hold: false, roomsSerial: 131, deploymentId: 'candidate-worker',
};

describe('early staging publish', () => {
  test('admits the signed alias and candidate before the live tour completes', () => {
    expect(nextAdmission(build, release, ci, alias, candidate)).toEqual({
      staging_build: build, staging_qualification: JSON.stringify({ build, serial: 131, j475: { releaseCi: ci } }),
    });
  });

  test.each([
    { ...alias, build: 'b'.repeat(40) },
    { ...alias, channel: 'production' },
    { ...alias, serial: 130 },
    { ...alias, deployment: { id: 'other-worker' } },
    undefined,
  ])('refuses a missing or mismatched alias', current => {
    expect(nextAdmission(build, release, ci, current, candidate)).toBeUndefined();
  });

  test.each([
    { ...candidate, release: 'v0.1.64' },
    { ...candidate, roomsSerial: 129 },
    { ...candidate, status: 'hold', hold: true },
    { ...candidate, kind: 'live' },
    undefined,
  ])('refuses a missing, live or held candidate proof', current => {
    expect(nextAdmission(build, release, ci, alias, current)).toBeUndefined();
  });

  test('requires a hosted release CI receipt', () => {
    expect(nextAdmission(build, release, 0, alias, candidate)).toBeUndefined();
  });
});

test('train CI proves the exact build after running packed tests and the required jobs', () => {
  const green = { conclusion: 'success', status: 'completed' };
  const jobs = [
    ...['boundaries', 'nine-ring1-build', 'memory-client-build'].map(name => ({ name, ...green })),
    { name: 'tests (1)', ...green, steps: [{ name: "Run this job's packed share", ...green }] },
  ];
  const run = { headSha: build, databaseId: ci, ...green, jobs };
  expect(provesTrainCi(run, build)).toBe(true);
  expect(provesTrainCi(run, 'b'.repeat(40))).toBe(false);
  expect(provesTrainCi({ ...run, conclusion: 'failure' }, build)).toBe(false);
  expect(provesTrainCi({ ...run, jobs: jobs.slice(1) }, build)).toBe(false);
  expect(provesTrainCi({ ...run, jobs: jobs.slice(0, -1) }, build)).toBe(false);
});

test('the release source accepts a green qualification on the exact main SHA', () => {
  const green = { conclusion: 'success', status: 'completed' };
  const jobs = [
    ...['boundaries', 'nine-ring1-build', 'memory-client-build'].map(name => ({ name, ...green })),
    { name: 'tests (1)', ...green, steps: [{ name: "Run this job's packed share", ...green }] },
  ];
  const run = { headSha: build, databaseId: ci, workflowName: 'ci', headBranch: 'main', event: 'workflow_dispatch', ...green, jobs };
  expect(provesTrainSource(run, build)).toBe(true);
  expect(provesTrainSource({ ...run, event: 'push' }, build)).toBe(true);
  for (const change of [
    { headSha: 'b'.repeat(40) }, { headBranch: 'release/v0.1.65' }, { workflowName: 'preview' },
    { event: 'pull_request' }, { status: 'in_progress' }, { conclusion: 'cancelled' },
    { jobs: jobs.slice(0, -1) },
  ]) expect(provesTrainSource({ ...run, ...change }, build)).toBe(false);
});


test('FR6: the train takes a reused release run only for a release-only build over the proved cut', () => {
  const repo = createTempRepo();
  try {
    const manifest = (version: string) => JSON.stringify({ name: '@wildshard/engine', version });
    const cut = repo.commit({ 'package.json': manifest('0.1.36'), 'CHANGELOG.md': '## v0.1.36\n' }, 'cut');
    const head = repo.commit({ 'package.json': manifest('0.1.37'), 'CHANGELOG.md': '## v0.1.37\n\n- New\n\n## v0.1.36\n' }, 'release');
    const green = { conclusion: 'success', status: 'completed' }, skipped = { conclusion: 'skipped', status: 'completed' };
    const jobs = [...Array.from({ length: 9 }, (_, at) => ({ name: `tests (${at + 1})`, ...green })), { name: 'memory-client-build', ...skipped }];
    const run = { headSha: head, databaseId: ci, ...green, jobs };
    expect(provesTrainCi(run, head)).toBe(false);
    expect(provesReleaseReuse(run, head, 'v0.1.37', cut, repo.dir)).toBe(true);
    expect(provesReleaseReuse(run, head, 'v0.1.38', cut, repo.dir)).toBe(false);
    expect(provesReleaseReuse(run, head, 'v0.1.37', head, repo.dir)).toBe(false);
    expect(provesReleaseReuse({ ...run, conclusion: 'failure' }, head, 'v0.1.37', cut, repo.dir)).toBe(false);
    expect(provesReleaseReuse({ ...run, jobs: [{ name: 'tests (1)', conclusion: 'failure', status: 'completed' }] }, head, 'v0.1.37', cut, repo.dir)).toBe(false);
    const code = repo.commit({ 'src/x.ts': 'export {};\n' }, 'code');
    expect(provesReleaseReuse({ ...run, headSha: code }, code, 'v0.1.37', head, repo.dir)).toBe(false);
  } finally { repo.cleanup(); }
});

describe('hosted run readback', () => {
  const publishJob = { name: 'publish', status: 'completed', conclusion: 'success' };
  const published = {
    databaseId: 45065429703, status: 'completed', conclusion: 'success', headSha: 'b'.repeat(40),
    headBranch: 'main', event: 'workflow_dispatch', workflowName: 'npm-publish', displayTitle: `npm next ${build}`,
    jobs: [publishJob],
  };
  const brokenWatch = async () => { throw new Error('HTTP 404'); };
  const cleanWatch = async () => {};

  test('a broken watcher recovers from the exact completed publish run', async () => {
    const run = await watchTrainRun(published.databaseId, brokenWatch, id => {
      expect(id).toBe(published.databaseId);
      return published;
    });
    expect(provesNpmNext(run, build)).toBe(true);
  });

  test.each([
    { ...published, databaseId: 1 },
    { ...published, status: 'in_progress' },
    { ...published, conclusion: 'failure' },
    { ...published, conclusion: 'cancelled' },
  ])('requires the exact completed success even if the watcher exits cleanly', async run => {
    for (const watch of [brokenWatch, cleanWatch]) {
      await expect(watchTrainRun(published.databaseId, watch, () => run, { tries: 2, pause: async () => {} }))
        .rejects.toThrow('did not prove success');
    }
  });

  test('a watcher that exits while the run is still going waits for its verdict', async () => {
    const reads = [{ ...published, status: 'in_progress', conclusion: '' }, { ...published, status: 'queued', conclusion: '' }, published];
    let pauses = 0;
    const run = await watchTrainRun(published.databaseId, brokenWatch, () => reads.shift() ?? published,
      { pause: async () => { pauses++; } });
    expect(provesNpmNext(run, build)).toBe(true);
    expect(pauses).toBe(2);
  });

  test('holds when the watcher fails and the exact verdict is unavailable', async () => {
    await expect(watchTrainRun(published.databaseId, brokenWatch, () => {
      throw new Error('readback unavailable');
    })).rejects.toThrow('readback unavailable');
  });

  test.each([
    { ...published, displayTitle: `npm next ${'b'.repeat(40)}` },
    { ...published, displayTitle: 'npm latest v0.1.65' },
    { ...published, workflowName: 'ci' },
    { ...published, headBranch: 'plan/other' },
    { ...published, event: 'push' },
    { ...published, jobs: [{ ...publishJob, conclusion: 'skipped' }] },
  ])('refuses another build, workflow, trigger or skipped publish job', run => {
    expect(provesNpmNext(run, build)).toBe(false);
  });
});

describe('attribution before local QA', () => {
  test('a new cut needs ASSISTED_BY before the train spends its local QA; a prepared branch or a human release does not', () => {
    expect(attributionGap({}, false)).toContain('set ASSISTED_BY');
    expect(attributionGap({ ASSISTED_BY: ' ' }, false)).toContain('set ASSISTED_BY');
    expect(attributionGap({ ASSISTED_BY: 'Claude:claude-opus-5-5' }, false)).toBeUndefined();
    expect(attributionGap({}, true)).toBeUndefined();
    expect(attributionGap({ SKIP_ATTRIB: '1' }, false)).toBeUndefined();
  });
});

// COOK-READS-MIGRATED CM5: v0.1.121's cut run 502'd on its jobs list; its attempt's REST answer reads as `gh run view`.
describe('runFromRest', () => {
  test('maps a run and its attempt jobs to gh run view fields', () => {
    expect(runFromRest({id: 7, head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success', name: 'ci', event: 'push',
      head_branch: 'main', display_title: 'fix'}, {jobs: [{name: 'tests (1)', status: 'completed', conclusion: 'success'},
      {name: 'lint', status: 'in_progress', conclusion: null}]})).toEqual({databaseId: 7, headSha: 'a'.repeat(40), status: 'completed',
      conclusion: 'success', workflowName: 'ci', event: 'push', headBranch: 'main', displayTitle: 'fix',
      jobs: [{name: 'tests (1)', status: 'completed', conclusion: 'success'}, {name: 'lint', status: 'in_progress', conclusion: ''}]});
  });
});

// Meta QA 11-25 row 7: one failed `gh run` read held v0.1.91's train at 15:48 UTC; COOK-READS-MIGRATED CM5: three tries in ten
// seconds held v0.1.121's. A read now gets five tries over about 75 s.
describe('retryRead', () => {
  test('a passing hiccup is read again, not a hold', () => {
    let calls = 0; const pauses: number[] = [];
    expect(retryRead(() => { calls++; if (calls < 3) throw new Error('gh run'); return 'ok'; }, { pause: ms => { pauses.push(ms); } })).toBe('ok');
    expect(calls).toBe(3);
    expect(pauses).toEqual([5000, 10000]);
  });
  test('a failure on every try still holds', () => {
    let calls = 0;
    expect(() => retryRead(() => { calls++; throw new Error('gh run'); }, { pause: () => undefined })).toThrow('gh run');
    expect(calls).toBe(5);
  });
});

describe('fullCommitArgs', () => {
  test('refuses a short --commit, which gh would match to no run', () => {
    const full = 'a'.repeat(40);
    expect(fullCommitArgs(['run', 'list', '--commit', full])).toEqual(['run', 'list', '--commit', full]);
    expect(() => fullCommitArgs(['run', 'list', '--commit', 'bed86d8fb352'])).toThrow('full 40-character SHA');
    expect(() => fullCommitArgs(['run', 'list', '--commit'])).toThrow('full 40-character SHA');
    expect(fullCommitArgs(['run', 'view', '123'])).toEqual(['run', 'view', '123']);
  });
});

describe('releaseCiAdmission', () => {
  test('admits npm next on the exact release CI, the shape npm-publish.yml reads as J475', () => {
    const build = 'b'.repeat(40);
    const input = releaseCiAdmission(build, 45698418187);
    expect(input.staging_build).toBe(build);
    expect(JSON.parse(input.staging_qualification)).toEqual({ build, j475: { releaseCi: 45698418187 } });
    expect(() => releaseCiAdmission('889b423bed', 1)).toThrow('full build SHA');
    expect(() => releaseCiAdmission(build, 0)).toThrow('release CI run');
  });
});

describe('gateInputsMoved', () => {
  test("names the push gate's mid-gate install change, and nothing else", () => {
    expect(gateInputsMoved('release: git push failed (1)\nError: Full proof inputs unavailable; rerun the complete gate')).toBe(true);
    expect(gateInputsMoved('Error: Installed inputs changed during the gate; rerun the exact tree')).toBe(true);
    expect(gateInputsMoved('Error: release: main is past its newest green ci')).toBe(false);
  });
});

// QA 11-25 row 80: v0.1.93's local QA held on a phone-leg flake, and every rerun read the held verdict back.
test('a held local QA verdict stays as evidence and the rerun takes the next local folder', () => {
  const held = new Set(['/saved/local', '/saved/local-1']);
  expect(localAttemptDir('/saved', dir => held.has(dir))).toBe('/saved/local-2');
  expect(localAttemptDir('/saved', () => false)).toBe('/saved/local');
});

// QA 11-25 row 88: the lean move renamed the canonical checkout's scripts while a train could be running.
test('a train leg runs the cut from its own clone while the canonical checkout moves', () => {
  const repo = createTempRepo();
  try {
    repo.git(['remote', 'add', 'origin', 'https://github.com/project-wildshard/engine.git']);
    const cut = repo.commit({ 'scripts/leg.sh': 'echo cut\n' }, 'cut');
    const dir = cutTree(repo.dir, cut, join(dirname(repo.dir), 'cut-tree'));
    // Mid-run, the canonical checkout pulls a layout move and another lane edits it.
    repo.git(['mv', 'scripts', 'src']);
    repo.commit({ 'src/leg.sh': 'echo moved\n' }, 'move');
    writeFileSync(join(repo.dir, 'src/leg.sh'), 'echo dirty\n');
    expect(execFileSync('bash', ['scripts/leg.sh'], { cwd: cutTree(repo.dir, cut, dir), encoding: 'utf8' })).toBe('cut\n');
    expect(repo.git(['remote', 'get-url', 'origin'], dir)).toBe('https://github.com/project-wildshard/engine.git');
    writeFileSync(join(dir, 'scripts/leg.sh'), 'echo edited\n');
    expect(() => cutTree(repo.dir, cut, dir)).toThrow(/clean clone/u);
  } finally {
    repo.cleanup();
  }
  // Only git, gh and the repo-kit (which reads the engine only from its release worktree) run in the canonical checkout.
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  const fromRoot = [...train.matchAll(/runLogged\(root, (?:join\([^)]*\)|\w+), ([^,]+),/gu)].map(match => match[1]);
  expect(fromRoot.length).toBeGreaterThan(0);
  expect(fromRoot.filter(file => !["'gh'", 'kit'].includes(file ?? ''))).toEqual([]);
});

// QA 11-26 row 92: v0.1.103's local QA held on a cook hash with no indexes; the train cooks them from the cut before local QA.
test('the train prefills the cut\'s cook before local QA', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  const prefill = train.indexOf("'src/scripts/cook-prefill.mjs'"), local = train.indexOf("'src/scripts/staging-qa.mjs'");
  expect(prefill).toBeGreaterThan(0);
  expect(prefill).toBeLessThan(local);
  expect(train.slice(train.lastIndexOf('runLogged(', prefill), prefill)).toMatch(/^runLogged\(cut, join\(out, 'cook-prefill\.log'\)/u);
});

// J505: v0.1.94's first HOLD named an empty folder and a local.log the scratch cleanup had removed.
test('a HOLD writes its reason and the failed leg log into the folder it names, even when the clone step fails', () => {
  const work = mkdtempSync(join(tmpdir(), 'train-hold-'));
  const repo = createTempRepo();
  try {
    repo.git(['remote', 'add', 'origin', 'https://github.com/project-wildshard/engine.git']);
    let reason = '';
    try { cutTree(repo.dir, 'f'.repeat(40), join(work, 'cut-tree')); }
    catch (error) { reason = error instanceof Error ? error.message : String(error); }
    expect(reason).not.toBe('');
    const evidence = join(work, 'evidence');
    expect(readFileSync(writeHold(evidence, reason), 'utf8')).toBe(`${reason}\n`);
    const log = join(work, 'local.log');
    writeFileSync(log, 'Error: listen EINVAL: invalid argument pg.sock\n');
    const text = readFileSync(writeHold(evidence, `bash did not finish. See ${log}`), 'utf8');
    expect(text).toContain(`bash did not finish. See ${log}`);
    expect(text).toContain('listen EINVAL');
    // Meta WASM-HOST H19: the whole log stays beside hold.txt once the train removes its scratch (v0.1.126 kept 11 lines).
    const long = Array.from({ length: 500 }, (_, at) => `line ${String(at)}`).join('\n');
    writeFileSync(log, long);
    const whole = readFileSync(writeHold(evidence, `bash exited 1: ETIMEDOUT. See ${log}`), 'utf8');
    rmSync(log);
    expect(whole).toContain(`whole in ${join(evidence, 'log-1-local.log')}`);
    expect(readFileSync(join(evidence, 'log-1-local.log'), 'utf8')).toBe(long);
  } finally {
    repo.cleanup();
    rmSync(work, { recursive: true, force: true });
  }
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  expect(train).toMatch(/if \(evidence !== undefined\) writeHold\(evidence, [^\n]+\n\s+receipt\(lane, holdLine\(/u);
});

// v0.1.94's 08:09 HOLD: staging refused a dirty clone and nothing named the file or the leg that wrote it.
// Meta FAST-ENGINE-RELEASE FER6: the Alarms list names the cause, not only "HOLD vX train. See <dir>".
test('a HOLD receipt names the held step and its refusal: staging\'s finding first, else the train\'s stage', () => {
  const refusal = 'staging check refused: the signer finished without signing abcdef1: abcdef1 is not signed: packs missing (https://run/9)';
  const verdict = {findings: [{scenario: 'live smoke', key: 'smoke', severity: 'P2', text: 'slow'}, {scenario: 'signed candidate', key: 'deploy', severity: 'P1', text: `${refusal}\nmore`}]};
  expect(holdLine({tag: 'v0.1.10', stage: 'staging', error: `${refusal}\nstack`, evidence: '/e/train-v0.1.10', verdict}))
    .toBe(`HOLD v0.1.10 train. signed candidate: ${refusal}. See /e/train-v0.1.10.`);
  expect(holdLine({tag: 'v0.1.10', stage: 'cook prefill', error: 'bash did not finish. See /x/cook-prefill.log\n  at x', pair: ' a -> b.'}))
    .toBe('HOLD v0.1.10 train. a -> b. cook prefill: bash did not finish. See /x/cook-prefill.log.');
  expect(holdLine({tag: 'v0.1.10', stage: 'prepare', error: 'x'.repeat(400)})).toMatch(/^HOLD v0\.1\.10 train\. prepare: x{239}…\.$/u);
});

test('a leg that dirties the train clone is named with its files, and a clean clone passes', () => {
  const work = mkdtempSync(join(tmpdir(), 'train-dirt-'));
  const repo = createTempRepo();
  try {
    repo.git(['remote', 'add', 'origin', 'https://github.com/project-wildshard/engine.git']);
    const cut = repo.commit({ 'src/leg.sh': 'echo cut\n', '.gitignore': 'tmp/\n' }, 'cut');
    const dir = cutTree(repo.dir, cut, join(work, 'cut-tree'));
    writeFileSync(join(dir, '.gitignore'), 'tmp/\n');
    execFileSync('mkdir', ['-p', join(dir, 'tmp')]);
    writeFileSync(join(dir, 'tmp/scratch.log'), 'ignored\n');
    expect(treeDirt(dir, 'Local QA')).toBeUndefined();
    writeFileSync(join(dir, 'src/leg.sh'), 'echo edited\n');
    writeFileSync(join(dir, 'stray.json'), '{}\n');
    const dirt = treeDirt(dir, 'Local QA') ?? '';
    expect(dirt).toContain("Local QA left the train's clone");
    expect(dirt).toContain('M src/leg.sh');
    expect(dirt).toContain('?? stray.json');
  } finally {
    repo.cleanup();
    rmSync(work, { recursive: true, force: true });
  }
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  expect(train).toContain("treeDirt(cut, 'Local QA')");
  expect(train).toContain("treeDirt(stageTree, 'The staging build')");
  expect(train).toContain("treeDirt(stageTree, 'Staging go-live')");
});

test('PV17: the train\'s staging page leg publishes no content set', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  expect(train).toContain("[...pageArgs, 'build']");
  expect(train).not.toMatch(/'--content'/u);
});

// Meta FAST-ENGINE-RELEASE FER12: each release keeps its stage clock beside the evidence. The train names its stages in
// its dry run and enters each in that order; the production half adds its steps; the merge-back's end writes the TIMES
// line. A made-up clock and a temp folder: no release runs.
describe('the release clock', () => {
  const source = readFileSync('src/scripts/release-train.ts', 'utf8');

  test('the train enters every stage its dry run names, in order', () => {
    const entered = ['preflight', ...[...source.matchAll(/enter\('([^']+)'\)/gu)].map(match => match[1])];
    expect(entered).toEqual([...TRAIN_STAGES]);
    expect(source).toMatch(/stages: TRAIN_STAGES/u);
  });

  test('the file holds every stage in order, each ending after it starts, and the TIMES line spans train start to merge-back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-times-'));
    try {
      let minute = 0;
      const now = () => new Date(Date.UTC(2026, 10, 30, 12, 0) + (minute += 3) * 60_000);
      const file = join(dir, 'v0.1.10.jsonl');
      const production = ['preflight', 'clone', 'page upload', 'tag', 'signed', 'page go-live', 'static Doctor', 'placed-zone flip', 'cook', 'merge-back'];
      const train = stageClock(file, 'v0.1.10', now);
      for (const stage of TRAIN_STAGES) train.stage(stage);
      train.end();
      const half = stageClock(file, 'v0.1.10', now);
      for (const step of production) { half.stage(step); half.end(); }
      const times = readTimes(file, 'v0.1.10');
      expect(times.stages.map(stage => stage.name)).toEqual([...TRAIN_STAGES, ...production]);
      for (const stage of times.stages) expect(Date.parse(stage.end ?? ''), stage.name).toBeGreaterThan(Date.parse(stage.start));
      expect(timesLine(times)).toBe(`TIMES v0.1.10 ${3 * (2 * TRAIN_STAGES.length + 2 * production.length - 1)} min, train start to merge-back`);
      expect(timesLine(readTimes(join(dir, 'none.jsonl'), 'v0.1.10'))).toBeUndefined();
    } finally { rmSync(dir, {recursive: true, force: true}); }
  });
});

// Meta FAST-ENGINE-RELEASE FER32: sonnet-rel112 resumed the timer's held v0.1.112 and ran local QA again (5.2 minutes).
test('a lane taking over a held tag reads another lane\'s passing local QA for the same cut', () => {
  const proofs = mkdtempSync(join(tmpdir(), 'fer32-local-'));
  const folder = 'train-v0.1.112-2a6bd6a3';
  const put = (lane: string, attempt: string, verdict: string) => {
    mkdirSync(join(proofs, lane, folder, attempt), { recursive: true });
    writeFileSync(join(proofs, lane, folder, attempt, 'verdict.json'), verdict);
  };
  try {
    expect(passedLocalQa(proofs, folder, () => true)).toBeUndefined();
    put('release-timer', 'local', 'held');
    put('release-timer', 'local-1', 'pass');
    put('sonnet-rel112', 'staging', 'pass');
    mkdirSync(join(proofs, 'release-timer', 'train-v0.1.112-60174143', 'local'), { recursive: true });
    writeFileSync(join(proofs, 'release-timer', 'train-v0.1.112-60174143', 'local', 'verdict.json'), 'pass');
    const passes = (file: string) => readFileSync(file, 'utf8') === 'pass';
    // Only a local attempt of this tag and cut counts: never staging, never another cut's folder, never a held one.
    expect(passedLocalQa(proofs, folder, passes)).toBe(join(proofs, 'release-timer', folder, 'local-1', 'verdict.json'));
    expect(passedLocalQa(proofs, 'train-v0.1.113-4f843a29', passes)).toBeUndefined();
  } finally { rmSync(proofs, { recursive: true, force: true }); }
});

// Meta FAST-ENGINE-RELEASE FER33: v0.1.113's release CI started a server-release run before the staging upload published the
// server book, so it held and go-live dispatched a second (3.5 minutes); the staging cook then waited for the preparation
// client, built only after the exact CI. The train now publishes the book first and builds the archives beside the CI.
describe('FER33: the staging book before the exact CI', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  const at = (text: string) => {
    const index = train.indexOf(text);
    expect(index, text).toBeGreaterThan(0);
    return index;
  };

  test('takes staging, starts the archive builds, then publishes the book (observer armed first), all before it watches the CI', () => {
    const lock = at("unlockStaging = pidLock(join(root, '.git', 'release-train.lock'))");
    const archives = at('builtArchives = failure(buildArchives())');
    const observer = at('armObserver(leg,'), build = at("[...pageArgs, 'build'], env)"), armed = at('await observer.armed');
    const upload = at("[...pageArgs, 'upload'], env)");
    const watch = at("const releaseCi = await watchRun(ci, join(out, 'release-ci.log'))");
    expect(at("receipt(lane, `NOTE ${tag} prepared at")).toBeLessThan(lock);
    expect([lock, archives, observer, build, armed, upload, watch]).toEqual([lock, archives, observer, build, armed, upload, watch].toSorted((a, b) => a - b));
    // The archives are awaited only for the upload, after the CI's signer made the staging release.
    expect(at('await (builtArchives ?? failure(buildArchives()))')).toBeGreaterThan(watch);
    // Go-live arms no second observer when the train's is seated.
    expect(train).toContain("...(observerArmed ? ['--observer-armed'] : [])");
  });

  test('the dry run prints that order beside its stages', () => {
    expect(train).toMatch(/stages: TRAIN_STAGES, beside: TRAIN_BESIDE, order: TRAIN_ORDER/u);
    expect(TRAIN_STAGES.indexOf('staging book')).toBe(TRAIN_STAGES.indexOf('prepare') + 1);
    expect(TRAIN_STAGES.indexOf('exact release CI')).toBe(TRAIN_STAGES.indexOf('staging book') + 1);
    const step = (word: string) => TRAIN_ORDER.findIndex(line => line.startsWith(word));
    expect([step('local QA'), step('prepare'), step('staging book'), step('client archives'), step('exact release CI'), step('staging go-live')]).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

// Meta FAST-ENGINE-RELEASE FER34: each staging attempt cloned a new stage tree, rebuilt and re-uploaded the page, and walked
// both legs again; a lane taking over the timer's held tag started from attempt 0. Made-up folders: no release runs.
describe('FER34: a staging retry keeps what passed', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');

  test('the stage tree, its page state and build outlive a held attempt, and go before the next tag or after a pass', () => {
    expect(train).toContain("const stageHome = join(root, 'tmp', 'release-stage'), kept = join(stageHome, basename(saved));");
    expect(train).toContain("leg = await legTree(build, 'stage-tree', kept);");
    // A kept build and upload are not done again (FER33's book step reads the kept page state).
    expect(train).toContain("if (pageState()?.build?.build !== build) await runLogged(leg,");
    expect(train).toContain("if (pageState()?.upload?.build !== build) await runLogged(leg,");
    expect(train.indexOf('rmSync(stageTree, { recursive: true, force: true })')).toBeGreaterThan(train.indexOf('DONE FS28'));
    // Go-live gets the held attempt, whose passing legs it keeps (src/test/staging-deploy-ms9.test.mjs).
    expect(train).toContain('`--qa-out=${deployRoot}`, ...legsFrom,');
  });

  test('a lane taking over reads another lane\'s newest held attempt for the same tag and cut', () => {
    const proofs = mkdtempSync(join(tmpdir(), 'fer34-staging-'));
    const folder = 'train-v0.1.112-2a6bd6a3';
    const put = (lane: string, attempt: string, verdict: string, at: number) => {
      const file = join(proofs, lane, folder, attempt, 'verdict.json');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, verdict);
      execFileSync('touch', ['-t', `2026120110${String(at).padStart(2, '0')}`, file]);
      return file;
    };
    try {
      expect(heldStagingAttempt(proofs, folder, () => true)).toBeUndefined();
      put('release-timer', 'staging', 'held', 1);
      const newest = put('release-timer', 'staging-2', 'held', 3);
      put('release-timer', 'local', 'held', 5);
      put('opus-x', 'staging-1', 'pass', 4);
      put('opus-x', 'train-v0.1.112-60174143', 'held', 6);
      const held = (file: string) => readFileSync(file, 'utf8') === 'held';
      expect(heldStagingAttempt(proofs, folder, held)).toBe(newest);
      expect(heldStagingAttempt(proofs, 'train-v0.1.113-4f843a29', held)).toBeUndefined();
    } finally { rmSync(proofs, { recursive: true, force: true }); }
    expect(train).toMatch(/heldStagingAttempt\(dirname\(dirname\(saved\)\), basename\(saved\),/u);
  });
});

// Meta FAST-ENGINE-RELEASE FER36: local QA (4.8 to 7.7 minutes) ran before prepare and the exact CI (3.1), which do not read
// it. It now runs beside them, and the train holds on it before anything staging sees.
describe('FER36: local QA beside prepare and the CI', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  const at = (text: string, from = 0) => {
    const index = train.indexOf(text, from);
    expect(index, text).toBeGreaterThan(0);
    return index;
  };

  test('starts prepare while local QA runs, and holds before the book, npm next and go-live when local QA holds', () => {
    const started = at("localRun = failure((async () => {"), qa = at("'src/scripts/staging-qa.mjs'"), prepare = at("enter('prepare')");
    expect(started).toBeLessThan(qa);
    expect(qa).toBeLessThan(prepare);
    // Nothing awaits local QA between its start and prepare.
    expect(train.slice(started, prepare)).not.toMatch(/await localPassed\(\)/u);
    const book = at('await localPassed();', prepare), upload = at("[...pageArgs, 'upload'], env)");
    expect(book).toBeLessThan(upload);
    const ciGreen = at('exact release CI ${ci} green'), afterCi = at('await localPassed();', book + 1);
    expect(afterCi).toBeGreaterThan(ciGreen);
    expect(afterCi).toBeLessThan(at('await publishNext(releaseCiAdmission(build, ci))'));
    expect(afterCi).toBeLessThan(at("enter('staging')"));
    // A held local QA names its stage in the HOLD receipt.
    expect(train).toMatch(/holdStage = 'local QA';\n\s+throw error \?\? new Error\(`Local QA refused the cut: \$\{gap\}`\)/u);
  });

  test('the dry run prints the overlap: local QA on its own clock line, beside the train', () => {
    expect(TRAIN_STAGES).not.toContain('local QA');
    expect(TRAIN_BESIDE).toEqual(['local QA']);
    expect(TRAIN_ORDER[0]).toMatch(/^local QA: .*beside prepare, the staging page build and the exact CI/u);
    expect(train).toContain("beside.stage('local QA');");
  });
});

test('a client archive the release CI published first stands only for this release; one the train uploaded must match its bytes (v0.1.124 hold)', () => {
  const build = 'a'.repeat(40), ci = { digest: `sha256:${'c'.repeat(64)}` }, local = `sha256:${'b'.repeat(64)}`;
  const expected = { build, version: '0.1.124', preparation: false };
  const actions = (version: unknown) => ({ uploader: 'github-actions[bot]', version });
  expect(archiveAccepted(ci, false, local, actions({ build, clientVersion: '0.1.124' }), expected)).toBe(true);
  // a leftover from another run's commit, another release, the other archive kind or another uploader refuses
  expect(archiveAccepted(ci, false, local, actions({ build: 'd'.repeat(40), clientVersion: '0.1.124' }), expected)).toBe(false);
  expect(archiveAccepted(ci, false, local, actions({ build, clientVersion: '0.1.123' }), expected)).toBe(false);
  expect(archiveAccepted(ci, false, local, actions({ build, clientVersion: '0.1.124', preparationOnly: true }), expected)).toBe(false);
  expect(archiveAccepted(ci, false, local, { uploader: 'raynos', version: { build, clientVersion: '0.1.124' } }, expected)).toBe(false);
  expect(archiveAccepted(ci, false, local, actions(undefined), expected)).toBe(false);
  // the train's own upload is judged by its bytes; a missing archive refuses
  expect(archiveAccepted(ci, true, local, undefined, expected)).toBe(false);
  expect(archiveAccepted({ digest: local }, true, local, undefined, expected)).toBe(true);
  expect(archiveAccepted(undefined, false, local, actions({ build, clientVersion: '0.1.124' }), expected)).toBe(false);
});

test('a refused client archive says why, so the hold names it (v0.1.125 held on "Could not verify" alone)', () => {
  const build = 'a'.repeat(40), ci = { digest: `sha256:${'c'.repeat(64)}` }, local = `sha256:${'b'.repeat(64)}`;
  const expected = { build, version: '0.1.125', preparation: false };
  const actions = (version: unknown) => ({ uploader: 'github-actions[bot]', version });
  expect(archiveRefusal(ci, false, local, actions({ build, clientVersion: '0.1.125' }), expected)).toBeUndefined();
  expect(archiveRefusal(undefined, false, local, undefined, expected)).toMatch(/never became ready/u);
  expect(archiveRefusal(ci, true, local, undefined, expected)).toMatch(/tag holds sha256:c+, not the local build's sha256:b+/u);
  expect(archiveRefusal(ci, false, local, { uploader: 'raynos', version: {} }, expected)).toMatch(/another uploader published it first \(raynos\)/u);
  expect(archiveRefusal(ci, false, local, actions(undefined), expected)).toMatch(/version\.json could not be read/u);
  expect(archiveRefusal(ci, false, local, actions({ build, clientVersion: '0.1.124', preparationOnly: true }), expected))
    .toBe('GitHub Actions published it for another release: clientVersion 0.1.124 (want 0.1.125), preparationOnly true (want false)');
  expect(readFileSync('src/scripts/release-train.ts', 'utf8')).toContain('throw new Error(`Could not verify the uploaded ${name}: ${refused}`)');
});

test('an unprepared train cuts the commit release-now --cut names, and only a full SHA (WASM-HOST H19)', () => {
  expect(trainCut({})).toBeUndefined();
  expect(trainCut({ WS_RELEASE_CUT: '  ' })).toBeUndefined();
  expect(trainCut({ WS_RELEASE_CUT: '7'.repeat(40) })).toBe('7'.repeat(40));
  expect(() => trainCut({ WS_RELEASE_CUT: '7ff6ebf33' })).toThrow(/full 40-character/u);
});

test('a failed step names its exit and its last error line, not "did not finish" (v0.1.126 cook prefill)', () => {
  const log = '/tmp/train/cook-prefill.log', node = '/Users/x/.nvm/versions/node/v26.13.1/bin/node';
  const text = 'cook prefill: cooking 3 zones\nrecook 808892d0: 36 heads in 2323.9 s\n    if (failed) throw new Error(failed);\n\nError: Promotion refused: far-reach (refused: Decision ABI 1 decision rows were deleted)\n    at cookPrefill (cook-prefill.mjs:269:23)\n\nNode.js v26.13.1\n';
  expect(stepFailure(node, log, 1, null, text)).toBe(`node exited 1: Error: Promotion refused: far-reach (refused: Decision ABI 1 decision rows were deleted). See ${log}`);
  expect(stepFailure(node, log, null, 'SIGTERM', 'cook pine-hollow: phases validation@0ms\n')).toBe(`node was stopped by SIGTERM: cook pine-hollow: phases validation@0ms. See ${log}`);
  expect(stepFailure(node, log, 2, null, '')).toBe(`node exited 2. See ${log}`);
  // writeHold still finds the log by its `See <path>.log` and keeps its tail.
  expect(stepFailure(node, log, 1, null, text)).toMatch(/See (\/\S+\.log)\b/u);
});

// v0.1.127 to v0.1.129 held on "the asset never became ready": the release CI owned the devserver-client upload and finished
// it after the train's five minutes. The CI's own upload gets forty.
test('an archive the CI uploads is waited on for forty minutes, the train\'s own for five', () => {
  expect(assetWaitPolls(true) * 15).toBe(5 * 60);
  expect(assetWaitPolls(false) * 15).toBe(40 * 60);
});

describe('the train\'s tool runner', () => {
  test('a client archive download or upload gets 20 min; every other call keeps 30 s', () => {
    expect(commandTimeout('gh', ['release', 'download', 'server-staging-x', '-p', 'devserver-client.tar.gz'])).toBe(1_200_000);
    expect(commandTimeout('gh', ['release', 'upload', 'server-staging-x', 'devserver-client.tar.gz'])).toBe(1_200_000);
    expect(commandTimeout('gh', ['release', 'view', 'server-staging-x'])).toBe(30_000);
    expect(commandTimeout('gh', ['run', 'list'])).toBe(30_000);
    expect(commandTimeout('git', ['release', 'download'])).toBe(30_000);
  });

  test('a killed call says it timed out; a failed one names its last stderr line', () => {
    let killed: unknown;
    try { execFileSync('sleep', ['5'], { timeout: 100, stdio: 'pipe' }); } catch (error) { killed = error; }
    expect(commandFailure('gh', ['release', 'download'], killed, 100)).toBe('Could not run gh release from the release checkout: timed out after 0.1 s');
    let failed: unknown;
    try { execFileSync('sh', ['-c', 'echo first >&2; echo "HTTP 404: Not Found" >&2; exit 1'], { encoding: 'utf8', stdio: 'pipe' }); } catch (error) { failed = error; }
    expect(commandFailure('gh', ['api'], failed, 30_000)).toBe('Could not run gh api from the release checkout: HTTP 404: Not Found');
    expect(commandFailure('gh', ['run'], new Error('spawn gh ENOENT'), 30_000)).toBe('Could not run gh run from the release checkout');
  });
});
