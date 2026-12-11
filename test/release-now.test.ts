// @vitest-environment node
// Meta LEAN-RELEASE LR1 (D1): no timer; one on-demand command a lane runs. It refuses while a release holds the lock,
// within an hour of the last cut and when main has nothing new, at any hour (D12; only a timer keeps 08:00 to 22:00
// Cancún); otherwise it runs the whole train in one go. Its dry run decides and lists the steps and runs nothing. Made-up receipts and proof folders
// only; nothing is released.
// oxlint-disable-next-line import/no-nodejs-modules -- A fixture proof folder.
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';
import {publishedRefs, cancunHour, inReleaseHours, cutRuns, decide, parseCut, resumable, doctorKey, eligibleGreen, mainGreen, runGroup, stageEnded, stepHold, nextTag, PRODUCTION_PAGE, signingKey, stagingVerdict, startedBy, stepEnv, timerNotes, trainSteps, unpinnedLines, unpinnedUploads} from '../src/scripts/release-now.mjs';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

const NOW = Date.parse('2026-12-01T18:00:00Z');
const due = (status: string, hoursAgo = 5) => ({status, tag: 'v0.1.9', newCommits: 12, cutAt: new Date(NOW - hoursAgo * 3_600_000).toISOString()});

test('decide: refuses each of the three (lock, window, nothing new) and starts otherwise (LEAN-RELEASE LR1)', () => {
  expect(decide({due: due('due'), green: true, now: NOW})).toEqual({start: true, tag: 'v0.1.10', why: '12 commits since v0.1.9, cut 5 h ago; main green; no release running'});
  // 1. a release holds release.lock
  expect(decide({due: due('due'), holder: {tag: 'v0.1.10', lane: 'sonnet-rel10'}, green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.10 is running, lane sonnet-rel10; one release at a time'});
  // 2. the last cut is under 60 minutes old
  expect(decide({due: due('waiting', 0.75), green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.9 was cut 45 min ago; at most one cut an hour (meta LEAN-RELEASE D1)'});
  // 3. main has nothing new
  expect(decide({due: due('no-change'), green: true, now: NOW})).toMatchObject({start: false, why: 'main has nothing new since v0.1.9'});
  expect(decide({due: due('due'), green: true, eligible: null, now: NOW})).toMatchObject({start: false, why: 'no eligible green main CI carries commits since v0.1.9'});
  expect(decide({due: due('due', 1), green: true, now: NOW}).start).toBe(true);
  expect(decide({due: due('due'), green: false, now: NOW})).toMatchObject({start: false, why: 'engine main is red'});
  expect(decide({due: due('due'), green: undefined, now: NOW}).start).toBe(false);
  // Another lane's start is that lane's to finish; our own goes again.
  expect(decide({due: due('due'), started: 'sonnet-rel10', lane: 'opus-x', green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.10 was started by sonnet-rel10; that lane finishes it, or its HANDOFF frees it'});
  expect(decide({due: due('due'), started: 'opus-x', lane: 'opus-x', green: true, now: NOW}).start).toBe(true);
  expect(nextTag('v0.1.99')).toBe('v0.1.100');
});

test('decide: a red tip with an eligible green run starts; no eligible green run holds (FER3)', () => {
  const sha = 'c'.repeat(40);
  expect(decide({due: due('due'), green: false, eligible: {sha, newCommits: 9}, now: NOW})).toEqual({start: true, tag: 'v0.1.10',
    why: '12 commits since v0.1.9, cut 5 h ago; green main cccccccccc carries 9 (main tip red; the cut is that green commit); no release running'});
  expect(decide({due: due('due'), green: undefined, eligible: {sha, newCommits: 9}, now: NOW}).start).toBe(true);
  expect(decide({due: due('due'), green: false, eligible: null, now: NOW})).toMatchObject({start: false, why: 'no eligible green main CI carries commits since v0.1.9 (main tip is red)'});
  expect(decide({due: due('due'), green: true, eligible: null, now: NOW})).toMatchObject({start: false, why: 'no eligible green main CI carries commits since v0.1.9'});
  // A running release still wins over an eligible run.
  expect(decide({due: due('due'), holder: {tag: 'v0.1.10', lane: 'x'}, green: false, eligible: {sha, newCommits: 9}, now: NOW}).start).toBe(false);
});

test('eligibleGreen: the green run on main carrying the most commits since the build; none when none carries any (FER3)', () => {
  const [build, old, a, b, off] = ['0', '1', 'a', 'b', 'f'].map(c => c.repeat(40)) as [string, string, string, string, string];
  // a descends from build with 3 commits, b with 5; old is the build's ancestor; off is not on origin/main.
  const counts: Record<string, number> = {[a]: 3, [b]: 5, [off]: 7};
  const readGit = (args: string[]): string => {
    const [verb, , x, y] = args;
    if (verb === 'merge-base') {
      if (x === build && y === old) throw new Error('not an ancestor');
      if (x === off && y === 'refs/remotes/origin/main') throw new Error('not on main');
      return '';
    }
    return String(counts[(args.at(-1) ?? '').split('..')[1] ?? ''] ?? 0);
  };
  const run = (headSha: string, conclusion = 'success') => ({headSha, conclusion});
  expect(eligibleGreen([run(off), run(a), run(b), run(old)], build, readGit)).toEqual({sha: b, newCommits: 5});
  expect(eligibleGreen([run(b, 'failure'), run(a)], build, readGit)).toEqual({sha: a, newCommits: 3});
  expect(eligibleGreen([run(old), run(off), run(build)], build, readGit)).toBeNull();
  expect(eligibleGreen([], build, readGit)).toBeNull();
});

test('a failed step\'s HOLD names its last error line, not only its exit code (FER6)', () => {
  const stderr = 'progress 1\nstaging check refused: the signer finished without signing abc: abc is not signed: packs missing\nthe alias did not move unless an ALIAS MOVED line is above\n';
  expect(stepHold('v0.1.10', 'production page', stderr, 1)).toBe('HOLD v0.1.10 train. production page: staging check refused: the signer finished without signing abc: abc is not signed: packs missing (exit 1); '
    + 'this lane fixes it inside the release and runs release-now.mjs again (meta LEAN-RELEASE D1)');
  expect(stepHold('v0.1.10', 'cook', 'cooking a\ncook prefill failed: 3 zone(s) refused\ndone a\n', 1)).toMatch(/^HOLD v0\.1\.10 train\. cook: cook prefill failed: 3 zone\(s\) refused \(exit 1\);/u);
  expect(stepHold('v0.1.10', 'tag', '', 'SIGTERM')).toMatch(/^HOLD v0\.1\.10 train\. tag: failed \(exit SIGTERM\);/u);
});

test('decide: a timer starts a release only from 08:00 to 22:00 Cancún, UTC-5 all year (LEAN-RELEASE D1)', () => {
  const at = (utc: string) => Date.parse(`2026-12-01T${utc}:00Z`);
  const cut = (now: number) => ({...due('due'), cutAt: new Date(now - 5 * 3_600_000).toISOString()});
  expect(cancunHour(at('13:00'))).toBe(8);
  expect(cancunHour(at('02:59'))).toBe(21);
  expect(cancunHour(at('03:00'))).toBe(22);
  for (const utc of ['13:00', '20:00', '02:59']) {
    expect(inReleaseHours(at(utc))).toBe(true);
    expect(decide({due: cut(at(utc)), green: true, now: at(utc), timer: true}).start).toBe(true);
  }
  for (const utc of ['12:59', '03:00', '08:00']) {
    expect(inReleaseHours(at(utc))).toBe(false);
    expect(decide({due: cut(at(utc)), green: true, now: at(utc), timer: true})).toMatchObject({start: false, why: expect.stringMatching(/Cancún; a timer starts releases from 08:00 to 22:00/u)});
  }
});

// Jake 2026-12-10: "Ok the timer is off and it's on demand so we can nuke the 10pm to 8am quiet period for on demand, and
// keep it for timers" (meta LEAN-RELEASE D12).
test('decide: an on-demand release has no hours; every other gate stays (LEAN-RELEASE D12)', () => {
  const now = Date.parse('2026-12-03T08:00:00Z'); // 03:00 Cancún
  const cut = {...due('due'), cutAt: new Date(now - 5 * 3_600_000).toISOString()};
  expect(cancunHour(now)).toBe(3);
  expect(decide({due: cut, green: true, now})).toMatchObject({start: true, tag: 'v0.1.10'});
  expect(decide({due: cut, green: true, now, timer: true})).toMatchObject({start: false, why: 'it is 03:00 Cancún; a timer starts releases from 08:00 to 22:00 (meta LEAN-RELEASE D1, D12)'});
  expect(decide({due: cut, green: true, now, holder: {tag: 'v0.1.9', lane: 'x'}}).start).toBe(false);
  expect(decide({due: {...cut, status: 'waiting'}, green: true, now}).start).toBe(false);
  expect(decide({due: {...cut, status: 'no-change'}, green: true, now}).start).toBe(false);
  expect(decide({due: cut, green: true, eligible: null, now}).start).toBe(false);
  expect(decide({due: cut, green: false, now}).start).toBe(false);
});

test('the receipts: engine main green or red from main-watch (other repos ignored); who started a tag by hand', () => {
  const log = [
    '10:00 UTC main-watch MAIN RED aaaaaaaaaa..bbbbbbbbbb run 1: landers x; failed: t',
    '10:30 UTC main-watch main green cccccccccc (run 2; bbbbbbbbbb..cccccccccc; landed by x)',
    '10:40 UTC main-watch repo-kit MAIN RED 1111111111..2222222222 run 7: landers y; failed: check',
  ].join('\n');
  expect(mainGreen(log)).toBe(true);
  expect(mainGreen(`${log}\n11:00 UTC main-watch main still red cccccccccc..dddddddddd run 3: new; failed: t`)).toBe(false);
  expect(mainGreen('')).toBeUndefined();
  expect(startedBy('16:32 UTC sonnet-rel10 HOLD v0.1.10 train. See x.\n12:14 UTC codex-ms NOTE MA10-due-v0.1.10-abc 4 new', 'v0.1.10')).toBe('sonnet-rel10');
  expect(startedBy('12:14 UTC codex-ms NOTE MA10-due-v0.1.10-abc 4 new commits', 'v0.1.10')).toBeUndefined();
  expect(startedBy('16:32 UTC a START v0.1.100 cut', 'v0.1.10')).toBeUndefined();
  // FER14 (v0.1.108): the starting lane's HANDOFF frees the release; another lane's does not.
  const held = '21:56 Cancún sonnet-rel108 NOTE v0.1.108 starting train\n02:56 UTC sonnet-rel108 HOLD v0.1.108 train. cook prefill: x';
  expect(startedBy(`${held}\n21:58 Cancún sonnet-rel108 HANDOFF v0.1.108 held at cook prefill, nothing tagged`, 'v0.1.108')).toBeUndefined();
  expect(startedBy(`${held}\n22:07 Cancún opus-packs HANDOFF RP14: v0.1.108 held in cook-prefill`, 'v0.1.108')).toBe('sonnet-rel108');
  expect(startedBy(`${held}\n21:58 Cancún sonnet-rel108 HANDOFF v0.1.108 held\n23:00 UTC opus-x START v0.1.108 again`, 'v0.1.108')).toBe('opus-x');
  // FER24: an old timer hold is freed by the session that claimed and fixed it.
  const timer = '13:29 UTC release-timer START v0.1.112 cut from 60174143f8\n13:29 UTC release-timer HOLD v0.1.112 train. prepare: x\n14:00 UTC opus-coord CLAIM release v0.1.112: fixing';
  expect(startedBy(timer, 'v0.1.112')).toBe('release-timer');
  expect(startedBy(`${timer}\n14:30 UTC opus-coord HANDOFF v0.1.112 back to the release timer: FER23 landed`, 'v0.1.112')).toBeUndefined();
});

test('FER26: a prepared tag that held resumes for the lane that started it, or any lane once handed back, at any hour on demand', () => {
  const refs = ['refs/tags/v0.1.111', 'refs/remotes/origin/release/v0.1.111', 'refs/remotes/origin/release/v0.1.112'];
  const held = '16:03 UTC opus-a START v0.1.112 cut from green main\n16:37 UTC opus-a HOLD v0.1.112 train. staging: x';
  expect(resumable(refs, held, [], 'opus-a')).toBe('v0.1.112');
  expect(resumable(refs, held, [], 'opus-b')).toBeUndefined();
  const back = `${held}\n16:40 UTC opus-a HANDOFF v0.1.112 held at staging, fixed on main`;
  expect(resumable(refs, back, [], 'opus-b')).toBe('v0.1.112');
  expect(resumable([...refs, 'refs/tags/v0.1.112'], back, [], 'opus-b')).toBeUndefined();
  expect(resumable(refs, back, ['v0.1.112'], 'opus-b')).toBeUndefined();
  expect(resumable(refs, '16:37 UTC opus-a HOLD v0.1.112 train. staging: x', [], 'opus-a')).toBeUndefined();
  expect(decide({due: due('waiting', 0.5), green: true, resume: 'v0.1.112', now: NOW})).toEqual({start: true, tag: 'v0.1.112', resume: true, why: 'v0.1.112 resumes: prepared and held (FER26); no release running'});
  expect(decide({due: due('no-change'), green: true, resume: 'v0.1.112', now: Date.parse('2026-12-01T06:00:00Z'), timer: true}).start).toBe(false);
  expect(decide({due: due('no-change'), green: true, resume: 'v0.1.112', now: Date.parse('2026-12-01T06:00:00Z')}).start).toBe(true);
  expect(decide({due: due('no-change'), holder: {tag: 'v0.1.112', lane: 'sonnet-rel112'}, green: true, resume: 'v0.1.112', now: NOW}).start).toBe(false);
});

test('the release notes pass repo-kit release-branch.mjs: one to five `- ` bullets of 14 to 142 characters (v0.1.108)', () => {
  // repo-kit scripts/release-branch.mjs's rule, as it refused v0.1.108's prepare.
  const passes = (text: string) => {
    const lines = text.trim().split('\n').filter(line => line.trim() !== '');
    return lines.length >= 1 && lines.length <= 5 && lines.every(line => line.startsWith('- ') && line.length >= 14 && line.length <= 142);
  };
  const many = [...Array.from({length: 40}, (_, i) => `chore(x): tidy thing number ${i}`), 'fix(cook): keep caches warm', `feat(timer): ${'long '.repeat(40)}`, 'wip'];
  const notes = timerNotes('v0.1.108', 'v0.1.107', many);
  expect(passes(notes)).toBe(true);
  expect(notes.split('\n')[0]).toBe('- Release v0.1.108: 43 green commits since v0.1.107.');
  expect(notes).toContain('- Keep caches warm');
  expect(notes).toMatch(/- Long .*\.\.\.\n/u);
  expect(passes(timerNotes('v0.1.9', 'v0.1.8', ['fix: a']))).toBe(true);
  expect(passes(timerNotes('v0.1.9', 'v0.1.8', []))).toBe(true);
});

test('the release notes pass engine\'s changelog push guard: plain words, never a commit subject (FER23, v0.1.112)', () => {
  // v0.1.112's prepare push was refused: "fix(npm-final): read latest from dist-tags" is a commit subject.
  expect(timerNotes('v0.1.112', 'v0.1.111', ['fix(npm-final): read latest from dist-tags'])).toBe(
    '- Release v0.1.112: 1 green commit since v0.1.111.\n- Read latest from dist-tags\n');
  const notes = timerNotes('v0.1.9', 'v0.1.8', ['feat(x)!: `renderer` swap for phones', 'fix: drop src/scripts/a.mjs', 'fix: revert 1234567abc', 'perf: ok']);
  expect(notes).toBe('- Release v0.1.9: 4 green commits since v0.1.8.\n- Renderer swap for phones\n');
});

test('the train runs staging, then the one production half the hand path shares (Q19, FER9, FER10)', () => {
  const steps = trainSteps({tag: 'v0.1.10', root: '/e', notes: '/e/n.md'});
  expect(steps.map(step => [step.name, step.beside === true])).toEqual([['preflight', false], ['staging train', false], ['production upload', true], ['production', false]]);
  // FER8: production's inputs are proved first, before any cut, build, tag or upload.
  expect(steps[0]?.argv()).toEqual(['node', 'src/scripts/release-preflight.mjs', 'production', 'v0.1.10']);
  expect(steps[1]?.argv()).toEqual(['bash', '/e/src/scripts/release.sh', 'v0.1.10', '--notes', '/e/n.md']);
  // FER10: the page is built and uploaded beside the staging train, before the tag.
  expect(steps[2]?.argv()).toEqual(['node', 'src/scripts/release-production.mjs', 'v0.1.10', '--upload']);
  expect(steps.at(-1)?.argv()).toEqual(['bash', '/e/src/scripts/release.sh', 'v0.1.10', '--production']);
});

test('no step waits on npm\'s listing (FER1); merge-back\'s npm-final is the one npm wait', () => {
  for (const step of trainSteps({tag: 'v0.1.10', root: '/e', notes: '/e/n.md'})) expect(step.argv()).not.toContain('--published');
});

test('the static Doctor reads production\'s origin and the pinned public key from the Mac\'s key file', () => {
  const pinned = `302a300506032b6570032100${'ab'.repeat(32)}`;
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-timer-doctor-')));
  roots.push(root);
  const hex = join(root, 'key.pub.hex');
  expect(doctorKey(pinned, {}, hex)).toBeUndefined();
  writeFileSync(hex, `${pinned}\n`);
  expect(doctorKey(pinned, {}, hex)).toBe(pinned);
  expect(doctorKey(pinned, {WS_DOCTOR_KEY: `302a300506032b6570032100${'cd'.repeat(32)}`}, hex)).toBeUndefined();
  writeFileSync(hex, 'not a key\n');
  expect(doctorKey(pinned, {}, hex)).toBeUndefined();
  expect(PRODUCTION_PAGE).toBe('https://play.wildshard.io');
});

test('a step runs as the calling lane with no agent trailer unless the session named its model', () => {
  expect(stepEnv({PATH: '/bin'}, {A: '1'}, 'opus-x')).toEqual({PATH: '/bin', A: '1', WS_LANE_NAME: 'opus-x', SKIP_ATTRIB: '1'});
  expect(stepEnv({ASSISTED_BY: 'Claude:claude-opus-5-5'}, {}, 'opus-x')).toEqual({ASSISTED_BY: 'Claude:claude-opus-5-5', WS_LANE_NAME: 'opus-x'});
});

test('the production page build reads the signing key from the Mac\'s key file', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-timer-key-')));
  roots.push(root);
  const pem = join(root, 'key.pem');
  expect(signingKey({}, pem)).toBeUndefined();
  writeFileSync(pem, 'PEM\n');
  expect(signingKey({}, pem)).toBe('PEM');
  expect(signingKey({E7_RELEASE_SIGNING_KEY: 'ENV'}, pem)).toBe('ENV');
});

test('the staging verdict is the newest verdict.json under the tag\'s train folder', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-timer-')));
  roots.push(root);
  const write = (path: string, at: number) => { mkdirSync(join(root, path, '..'), {recursive: true}); writeFileSync(join(root, path), '{}'); utimesSync(join(root, path), at, at); };
  write('release/train-v0.1.10-aaaa/qa/verdict.json', 1000);
  write('release/train-v0.1.10-aaaa/deploy/verdict.json', 2000);
  write('release/train-v0.1.9-bbbb/deploy/verdict.json', 3000);
  expect(stagingVerdict('v0.1.10', root)).toBe(join(root, 'release/train-v0.1.10-aaaa/deploy/verdict.json'));
  expect(stagingVerdict('v0.1.11', root)).toBeUndefined();
});

test('no release timer: nothing in engine installs one (LEAN-RELEASE LR1)', () => {
  const source = readFileSync(join(import.meta.dirname, '../src/scripts/release-now.mjs'), 'utf8');
  expect(source).not.toMatch(/StartInterval|launchctl|LaunchAgents/u);
  expect(existsSync(join(import.meta.dirname, '../src/scripts/release-timer.mjs'))).toBe(false);
  expect(readFileSync(join(import.meta.dirname, '../src/scripts/release-due.mjs'), 'utf8')).not.toMatch(/StartInterval|launchctl/u);
});

// Meta FAST-ENGINE-RELEASE FER18: with v0.1.108 superseded, the clock reads v0.1.107 and the release is v0.1.109, never v0.1.108.
test('the release names the version after a superseded cut', () => {
  expect(decide({due: {...due('due', 27), tag: 'v0.1.107', next: 'v0.1.109'}, green: true, now: NOW})).toMatchObject({start: true, tag: 'v0.1.109'});
});

// Meta FAST-ENGINE-RELEASE FER32: the production upload waits for the train's staging page build and never outlives a
// held train. FER33 moved that build before the exact CI, beside the client archives, so the upload waits for the CI.
// Made-up steps: nothing runs.
test('FER32: the production upload starts after the exact release CI, and a held train stops it at once', async () => {
  const steps = trainSteps({tag: 'v0.1.10', root: '/e', notes: '/e/n.md'});
  expect(steps.find(step => step.name === 'production upload')?.after).toBe('exact release CI');
  type Step = {name: string, after?: string};
  const group: Step[] = [{name: 'staging train'}, {name: 'production upload', after: 'staging page build'}];
  const harness = (main: Promise<string | undefined>, built: () => boolean, upload: () => Promise<string | undefined> = () => Promise.resolve(undefined)) => {
    const started: string[] = [], stopped: string[] = [];
    let ticks = 0;
    const result = runGroup(group, {
      start: step => {
        started.push(step.name);
        return {done: step.name === 'staging train' ? main : upload(), stop: () => { stopped.push(step.name); }};
      },
      ready: built, sleep: () => { ticks += 1; return Promise.resolve(); }, pollMs: 1,
    });
    return {started, stopped, result, ticks: () => ticks};
  };
  // A train held before its staging page build (v0.1.112 at prepare): the upload never starts and the HOLD is at once.
  let failTrain: (hold: string) => void = () => {};
  const held = harness(new Promise(resolve => { failTrain = resolve; }), () => false);
  await Promise.resolve();
  failTrain('HOLD v0.1.10 train. prepare: refused');
  expect(await held.result).toEqual({ran: ['staging train'], hold: 'HOLD v0.1.10 train. prepare: refused'});
  expect(held.started).toEqual(['staging train']);
  // The page built: the upload starts beside the rest of the train, and both finish before the next group.
  let built = false, finishTrain: () => void = () => {};
  const clean = harness(new Promise(resolve => { finishTrain = () => { resolve(undefined); }; }), () => built);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect(clean.started).toEqual(['staging train']);
  built = true;
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect(clean.started).toEqual(['staging train', 'production upload']);
  finishTrain();
  expect(await clean.result).toEqual({ran: ['staging train', 'production upload']});
  // A train that held after the upload started stops it, and the train's hold is the one reported.
  let late: (hold: string) => void = () => {};
  const stoppedUpload = harness(new Promise(resolve => { late = resolve; }), () => true, () => Promise.resolve('HOLD v0.1.10 train. production upload: SIGTERM'));
  await Promise.resolve();
  late('HOLD v0.1.10 train. zone entry: a -> b');
  expect(await stoppedUpload.result).toEqual({ran: ['staging train', 'production upload'], hold: 'HOLD v0.1.10 train. zone entry: a -> b'});
  expect(stoppedUpload.stopped).toEqual(['production upload']);
});

test('FER32: stageEnded reads only a stage of this run that ended', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fer32-'));
  const file = join(dir, 'v0.1.10.jsonl');
  writeFileSync(file, `${JSON.stringify({tag: 'v0.1.10', name: 'staging page build', start: '2026-12-01T10:00:00.000Z', end: '2026-12-01T10:01:30.000Z'})}\n`);
  expect(stageEnded('v0.1.10', 'staging page build', '2026-12-01T09:59:00.000Z', file)).toBe(true);
  // An earlier attempt's build (before this run started) does not count.
  expect(stageEnded('v0.1.10', 'staging page build', '2026-12-01T10:05:00.000Z', file)).toBe(false);
  expect(stageEnded('v0.1.10', 'staging page go-live', '2026-12-01T09:59:00.000Z', file)).toBe(false);
  rmSync(dir, {recursive: true, force: true});
});

// Meta LEAN-RELEASE LR2 (D4): no rehearsal gate. A green main with no rehearsal receipt is cut.
test('LR2: a cut of a green main with no rehearsal receipt proceeds', () => {
  const [build, head] = ['0', 'e'].map(c => c.repeat(40)) as [string, string];
  const readGit = (args: string[]): string => (args[0] === 'rev-list' ? '6' : '');
  const eligible = eligibleGreen([{headSha: head, conclusion: 'success'}], build, readGit);
  expect(eligible).toEqual({sha: head, newCommits: 6});
  expect(decide({due: due('due'), green: true, eligible, now: NOW})).toMatchObject({start: true, tag: 'v0.1.10'});
  for (const file of ['release-train.ts', 'release-now.mjs', 'cook-ahead.mjs']) {
    expect(readFileSync(join(import.meta.dirname, '../src/scripts', file), 'utf8')).not.toMatch(/rehears|RELEASE-FIX|ALLOW_UNREHEARSED/iu);
  }
  expect(existsSync(join(import.meta.dirname, '../src/scripts/release-rehearsal.mjs'))).toBe(false);
});

test('--cut names one green main commit: only its runs are eligible, and a short or odd SHA is refused (WASM-HOST H19)', () => {
  const bridge = '7'.repeat(40), newest = '8'.repeat(40);
  expect(parseCut(['--live'])).toBeUndefined();
  expect(parseCut(['--live', `--cut=${bridge}`])).toBe(bridge);
  expect(() => parseCut(['--cut=7ff6ebf33'])).toThrow(/full 40-character/u);
  expect(() => parseCut([`--cut=${'X'.repeat(40)}`])).toThrow(/full 40-character/u);
  const runs = [{ headSha: newest, conclusion: 'success' }, { headSha: bridge, conclusion: 'success' }];
  expect(cutRuns(runs, undefined)).toEqual(runs);
  expect(cutRuns(runs, bridge)).toEqual([{ headSha: bridge, conclusion: 'success' }]);
  // eligibleGreen on the cut's runs picks the cut even though a newer green commit carries more.
  const readGit = (args: string[]) => (args[0] === 'rev-list' ? (args[3]?.endsWith(newest) ? '30' : '19') : '');
  expect(eligibleGreen(cutRuns(runs, bridge), 'b'.repeat(40), readGit)).toEqual({ sha: bridge, newCommits: 19 });
  expect(eligibleGreen(cutRuns(runs, undefined), 'b'.repeat(40), readGit)).toEqual({ sha: newest, newCommits: 30 });
});

// v0.1.129's production tag push was refused because Jake's overnight waiver reached the push hook's J381 check.
test('a step never carries the release-hours waiver', () => {
  const env = stepEnv({PATH: '/bin', ASSISTED_BY: 'Claude:claude-opus-5-5', ALLOW_OUTSIDE_RELEASE_HOURS: 'Jake: overnight'}, {}, 'opus-x');
  expect(env).toEqual({PATH: '/bin', ASSISTED_BY: 'Claude:claude-opus-5-5', WS_LANE_NAME: 'opus-x'});
});

// v0.1.129: the production tag step tagged locally and its push was refused; release-now then read the version as released.
test('a version tag only origin lacks is no release, so the prepared release resumes', () => {
  const refs = ['refs/tags/v0.1.128', 'refs/tags/v0.1.129', 'refs/tags/server-staging-abc', 'refs/remotes/origin/release/v0.1.129'];
  expect(publishedRefs(refs, ['refs/tags/v0.1.128'])).toEqual(['refs/tags/v0.1.128', 'refs/tags/server-staging-abc', 'refs/remotes/origin/release/v0.1.129']);
  expect(resumable(publishedRefs(refs, ['refs/tags/v0.1.128']), '00:00 UTC opus-x START v0.1.129 cut\n', [], 'opus-x')).toBe('v0.1.129');
});

test('unpinnedUploads: names each live upload past main\'s pin, the release would put it back (lane pins-catchup)', () => {
  // v0.1.139 shape, made-up slugs: production and staging both past the pin, staging alone past it, at the pin, behind it, unpinned.
  const pins = {shards: [
    {slug: 'zone-a', uploadNumber: 13, shardVersion: '0.0.12'}, {slug: 'zone-b', uploadNumber: 14, shardVersion: '0.0.13'},
    {slug: 'zone-c', uploadNumber: 20, shardVersion: '0.0.19'}, {slug: 'zone-d', uploadNumber: 7},
  ]};
  const catalogue = {shards: [
    {slug: 'zone-a', live: {revision: 16, shardVersion: '0.0.15'}, preview: {revision: 16, shardVersion: '0.0.15'}},
    {slug: 'zone-b', live: {revision: 14, shardVersion: '0.0.13'}, preview: {revision: 16, shardVersion: '0.0.15'}},
    {slug: 'zone-c', live: {revision: 20}, preview: {revision: 20}},
    {slug: 'zone-d', live: {revision: 6}, preview: null},
    {slug: 'unpinned', live: {revision: 5}, preview: {revision: 5}},
  ]};
  const rows = unpinnedUploads(pins, catalogue);
  expect(rows).toEqual([
    {slug: 'zone-a', revision: 16, version: '0.0.15', channels: ['production', 'staging'], pin: 13, pinVersion: '0.0.12'},
    {slug: 'zone-b', revision: 16, version: '0.0.15', channels: ['staging'], pin: 14, pinVersion: '0.0.13'},
  ]);
  const lines = unpinnedLines(rows);
  expect(lines[0]).toMatch(/^ {2}WARN 2 live uploads past main's pin: this release puts each back on its pin/u);
  expect(lines[1]).toBe('  WARN unpinned zone-a r16 0.0.15 (production, staging), main pins r13 0.0.12: plan/pin-zone-a-r16');
  expect(lines[2]).toBe('  WARN unpinned zone-b r16 0.0.15 (staging), main pins r14 0.0.13: plan/pin-zone-b-r16');
  expect(unpinnedLines([])).toEqual(['  unpinned uploads: none; every live upload is pinned on main']);
});
