// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER1: v0.1.107's lane sat 58 minutes in `release.sh --published` after the tag, waiting on an
// npm listing only production go-live starts. The wrapper refuses it before production serves the tag.
// oxlint-disable-next-line import/no-nodejs-modules -- The wrapper's source is read for the guard's place in it.
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {publishedGap} from '../src/scripts/published-guard.mjs';

test('--published refuses until production serves the tag, naming production go-live and merge-back', () => {
  expect(publishedGap('v0.1.107', {clientVersion: '0.1.107'})).toBeUndefined();
  expect(publishedGap('v0.1.107', {clientVersion: '0.1.105'})).toMatch(/^release: --published refused: production serves 0\.1\.105, not 0\.1\.107\. .*go-live.*release\.sh v0\.1\.107 --production.*merge-back/u);
  expect(publishedGap('v0.1.107', undefined)).toMatch(/production version\.json is unreadable/u);
  // FER10: the merge-back and npm-final compare the tag's build (v0.1.107: rooms on serial 60, the page on 07264dbf).
  const build = '7c534d52'.padEnd(40, '0');
  expect(publishedGap('v0.1.107', {build, clientVersion: '0.1.107'}, build, 'merge-back')).toBeUndefined();
  expect(publishedGap('v0.1.107', {build: '07264dbf'.padEnd(40, '5'), clientVersion: '0.1.105'}, build, 'merge-back'))
    .toMatch(/^release: --merge-back refused: production serves build 07264dbf55 \(0\.1\.105\), not v0\.1\.107's 7c534d5200\. .*release\.sh v0\.1\.107 --production/u);
});

test('the engine wrapper runs the guard before it hands --published to repo-kit, and the runbook says so', () => {
  const wrapper = readFileSync('src/scripts/release.sh', 'utf8');
  // The kit handoff is `run "$kit" "$@"` since the release-lock drop (8eb72a4a7): run execs, or runs the kit and exits.
  const guard = wrapper.indexOf('published-guard.mjs'), kit = wrapper.indexOf('run "$kit" "$@"');
  expect(guard).toBeGreaterThan(0);
  expect(kit).toBeGreaterThan(0);
  expect(guard).toBeLessThan(kit);
  const runbook = readFileSync('docs/server-release.md', 'utf8');
  expect(runbook).not.toMatch(/`--published` waits for npm's listing;/u);
  expect(runbook).toMatch(/`--published`, `--merge-back` and `npm-final\.mjs`\nrefuse until production's page names the tag's build/u);
  expect(readFileSync('src/scripts/page-release/npm-final.mjs', 'utf8')).toMatch(/publishedGap\(tag, await readProduction\(\), tagBuild\(tag, process\.cwd\(\)\), 'npm-final'\)/u);
});
