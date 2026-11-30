// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER1: v0.1.107's lane sat 58 minutes in `release.sh --published` after the tag, waiting on an
// npm listing only production go-live starts. The wrapper refuses it before production serves the tag.
// oxlint-disable-next-line import/no-nodejs-modules -- The wrapper's source is read for the guard's place in it.
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {publishedGap} from '../src/scripts/published-guard.mjs';

test('--published refuses until production serves the tag, naming production go-live and merge-back', () => {
  expect(publishedGap('v0.1.107', {clientVersion: '0.1.107'})).toBeUndefined();
  expect(publishedGap('v0.1.107', {clientVersion: '0.1.105'})).toMatch(/^release: --published refused: production serves 0\.1\.105, not 0\.1\.107\. .*go-live.*release\.sh v0\.1\.107 --merge-back/u);
  expect(publishedGap('v0.1.107', undefined)).toMatch(/production version\.json is unreadable/u);
});

test('the engine wrapper runs the guard before it hands --published to repo-kit, and the runbook says so', () => {
  const wrapper = readFileSync('src/scripts/release.sh', 'utf8');
  const guard = wrapper.indexOf('published-guard.mjs'), kit = wrapper.indexOf('exec "$kit" "$@"');
  expect(guard).toBeGreaterThan(0);
  expect(guard).toBeLessThan(kit);
  const runbook = readFileSync('docs/server-release.md', 'utf8');
  expect(runbook).not.toMatch(/`--published` waits for npm's listing;/u);
  expect(runbook).toMatch(/`--published` refuses until production serves the tag/u);
});
