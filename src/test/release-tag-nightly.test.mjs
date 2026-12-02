// Meta LEAN-RELEASE LR3 (D4): a release tag no longer reads the nightly. A tag pushes with a red nightly on record, and
// the red stays an Alarm: main-watch's `main NIGHTLY RED` receipt, which meta's Alarms list shows. Made-up runs only.
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {verdictReceipt} from '../scripts/nightly-keeper.ts';

const root = join(import.meta.dirname, '../..');
/** @type {any} */
const red = {id: 41, head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'failure', event: 'schedule', created_at: '2026-12-02T08:00:00Z'};

test('a tag push reads no nightly: the pre-push and release-check have no nightly gate', () => {
  const prePush = readFileSync(join(root, '.githooks/pre-push'), 'utf8');
  expect(prePush).not.toMatch(/release-nightly|ALLOW_NIGHTLY_FAILURES|ALLOW_STALE_NIGHTLY/u);
  expect(readFileSync(join(root, 'src/scripts/release-check.mjs'), 'utf8')).not.toMatch(/checkReleaseNightly|release-nightly/u);
  expect(existsSync(join(root, 'src/scripts/release-nightly.ts'))).toBe(false);
});

test('a red nightly on record is still an Alarm receipt', () => {
  const line = verdictReceipt([red], '', () => [{name: 'heads (driftwood)', conclusion: 'failure'}]);
  expect(line).toMatch(/^main NIGHTLY RED a{10} run 41: /u);
  expect(line).toContain('heads (driftwood)');
  // Once on record, it is not written twice; the Alarm stands until a green clears it.
  expect(verdictReceipt([red], `12:00 UTC main-watch ${line ?? ''}`, () => [])).toBeNull();
});
