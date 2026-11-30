// @vitest-environment node
// Meta RETIRE-ODD-JOBS OJ6 (D1; grill Q18, Q19, Q21): the release timer starts the next release when main has
// uncarried green commits over 4 hours past the last cut and nothing runs, then runs the whole train in one go. Its dry
// run decides and lists the steps and runs nothing. Made-up receipts and proof folders only; nothing is released.
// oxlint-disable-next-line import/no-nodejs-modules -- A fixture proof folder.
import {mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';
import {briefLine, decide, mainGreen, nextTag, signingKey, stagingVerdict, startedBy, timerPlist, trainSteps} from '../src/scripts/release-timer.mjs';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

const NOW = Date.parse('2026-12-01T18:00:00Z');
const due = (status: string, hoursAgo = 5) => ({status, tag: 'v0.1.9', newCommits: 12, cutAt: new Date(NOW - hoursAgo * 3_600_000).toISOString()});

test('decide: starts only when due, main green, nothing running and nobody started the tag by hand', () => {
  expect(decide({due: due('due'), green: true, now: NOW})).toEqual({start: true, tag: 'v0.1.10', why: '12 commits since v0.1.9, cut 5 h ago; main green; no release running'});
  expect(decide({due: due('overdue', 9), green: true, now: NOW}).start).toBe(true);
  expect(decide({due: due('waiting', 2), green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.9 was cut 2 h ago; the window opens at 4 h'});
  expect(decide({due: due('no-change'), green: true, now: NOW})).toMatchObject({start: false, why: 'nothing new since v0.1.9'});
  expect(decide({due: due('due'), green: false, now: NOW})).toMatchObject({start: false, why: 'engine main is red'});
  expect(decide({due: due('due'), green: undefined, now: NOW}).start).toBe(false);
  expect(decide({due: due('due'), holder: {tag: 'v0.1.10', lane: 'sonnet-rel10'}, green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.10 is running, lane sonnet-rel10'});
  expect(decide({due: due('due'), started: 'sonnet-rel10', green: true, now: NOW})).toMatchObject({start: false, why: 'v0.1.10 was started by sonnet-rel10; that lane (or a CLAIM) finishes it'});
  expect(briefLine(decide({due: due('due'), green: true, now: NOW}))).toMatch(/^--- start a release \(meta RETIRE-ODD-JOBS D1\): v0\.1\.10: 12 commits/u);
  expect(briefLine(decide({due: due('waiting', 1), green: true, now: NOW}))).toBe('');
  expect(nextTag('v0.1.99')).toBe('v0.1.100');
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
});

test('the train runs staging, production and merge-back in one go (Q19); a missing input names itself', () => {
  const steps = trainSteps({tag: 'v0.1.10', root: '/e', notes: '/e/n.md', clone: '/e/tmp/c', need: what => { throw new Error(`missing ${what}`); }});
  expect(steps.map(step => step.name)).toEqual(['staging train', 'tag', 'npm listing', 'clean production clone', 'production page', 'static Doctor', 'placed-zone flip', 'cook', 'merge-back']);
  expect(steps[0]?.argv()).toEqual(['bash', '/e/src/scripts/release.sh', 'v0.1.10', '--notes', '/e/n.md']);
  expect(steps.at(-1)?.argv()).toEqual(['bash', '/e/src/scripts/release.sh', 'v0.1.10', '--merge-back']);
  expect(() => steps[4]?.argv()).toThrow('missing staging verdict');
  expect(() => steps[4]?.env?.()).toThrow('missing E7_RELEASE_SIGNING_KEY');
});

test('the production page build gets the signing key: page-release refuses to build without it', () => {
  const steps = trainSteps({tag: 'v0.1.10', root: '/e', notes: '/e/n.md', clone: '/e/tmp/c', need: what => `<${what}>`});
  expect(steps[4]?.name).toBe('production page');
  expect(steps[4]?.env?.()).toEqual({E7_RELEASE_SIGNING_KEY: '<E7_RELEASE_SIGNING_KEY>'});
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

test('the launchd job runs a dry run every 30 minutes unless installed --live', () => {
  const dry = timerPlist('/e', '/h', false);
  expect(dry).toContain('<string>/e/src/scripts/release-timer.mjs</string><string>--dry-run</string>');
  expect(dry).toContain('<key>StartInterval</key><integer>1800</integer>');
  expect(dry).toContain('<key>WS_LANE_NAME</key><string>release-timer</string>');
  expect(dry).toContain('<string>/h/.cache/wildshard/release-timer.log</string>');
  expect(timerPlist('/e', '/h', true)).toContain('<string>--live</string>');
});
