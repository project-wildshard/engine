// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER2g (grill Q3, Q8, Q21): the MacBook cooks every green main's pinned zones ahead of the release,
// so the train's prefill finds them made. It cooks only when the newest green main's cook lacks indexes and nothing holds
// cook.lock, pauses only for desktop-gpu.lock and a red main, and the prefill waits only for a cook-ahead run of its own
// cook hash. Pure decisions and a real lockf only; nothing is cooked.
// oxlint-disable-next-line import/no-nodejs-modules -- A held lockf lock is a real child process.
import {spawn} from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns its lock folder.
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {aheadPlist, cookLockPath, decideAhead, errorLine, LANE, lockfHeld, prefillWait} from '../src/scripts/cook-ahead.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'cook-ahead-'));
afterAll(() => { rmSync(scratch, {recursive: true, force: true}); });
const A = 'a'.repeat(64), B = 'b'.repeat(64), newest = {sha: 'c'.repeat(40), cookHash: A};

test('cooks when the newest green main lacks indexes and nothing holds the lock', () => {
  expect(decideAhead({gpuHeld: false, green: true, newest, missing: 3})).toEqual({cook: true, why: `3 pinned zone(s) lack an index at cook ${A.slice(0, 12)} (cccccccccc)`});
  expect(decideAhead({gpuHeld: false, green: undefined, newest, missing: 27}).cook).toBe(true);
});

test('cooks nothing when the indexes are there, the GPU lock or cook.lock is held, main is red, or no ci passed', () => {
  expect(decideAhead({gpuHeld: false, green: true, newest, missing: 0})).toMatchObject({cook: false, why: expect.stringMatching(/^every pinned zone has an index/u)});
  expect(decideAhead({gpuHeld: true, green: true, newest, missing: 3})).toMatchObject({cook: false, why: 'desktop-gpu.lock is held: a GPU measurement runs'});
  expect(decideAhead({gpuHeld: false, green: false, newest, missing: 3})).toMatchObject({cook: false, why: 'engine main is red'});
  expect(decideAhead({gpuHeld: false, green: true, holder: {tag: B, lane: 'sonnet-rel'}, newest, missing: 3})).toMatchObject({cook: false, why: `cook.lock is held by sonnet-rel (cook ${B.slice(0, 12)})`});
  expect(decideAhead({gpuHeld: false, green: true, missing: 3}).cook).toBe(false);
  // FER14 (v0.1.108): a release in flight owns its prefilled indexes; cook-ahead on a newer main waits it out.
  expect(decideAhead({gpuHeld: false, green: true, release: {tag: 'v0.1.108', lane: 'sonnet-rel108b'}, newest, missing: 27}))
    .toEqual({cook: false, why: 'release v0.1.108 is in flight (sonnet-rel108b)'});
  expect(decideAhead({gpuHeld: false, green: true, newest}).cook).toBe(false);
});

test('the train\'s prefill waits on cook.lock only for a cook-ahead run of its own cook hash', () => {
  const ahead = (tag: string) => ({pid: 4242, tag, lane: LANE, started: ''});
  expect(prefillWait(ahead(A), A)).toBe('wait');
  expect(prefillWait(ahead(B), A)).toBe('go');
  expect(prefillWait({...ahead(A), lane: 'sonnet-rel108'}, A)).toBe('go');
  expect(prefillWait(undefined, A)).toBe('go');
  // The prefill a cook-ahead run starts is its child, and runs under its lock.
  expect(prefillWait(ahead(A), A, 4242)).toBe('go');
  expect(cookLockPath({WS_COOK_LOCK: '/x/cook.lock'})).toBe('/x/cook.lock');
});

test('desktop-gpu.lock reads held only while a lockf holder lives', {skip: !existsSync('/usr/bin/lockf'), timeout: 15_000}, async () => {
  const file = join(scratch, 'desktop-gpu.lock');
  expect(lockfHeld(file)).toBe(false);
  const holder = spawn('/usr/bin/lockf', ['-k', file, 'sleep', '30'], {stdio: 'ignore'});
  try {
    for (let tries = 0; tries < 50 && !lockfHeld(file); tries++) await new Promise(done => { setTimeout(done, 100); });
    expect(lockfHeld(file)).toBe(true);
  } finally { holder.kill('SIGTERM'); }
  await new Promise(done => { holder.once('exit', done); });
  expect(lockfHeld(file)).toBe(false);
});

test('the LaunchAgent runs every 10 minutes at low priority, a dry run unless installed --live', () => {
  const dry = aheadPlist('/e', '/h', false);
  expect(dry).toContain('<string>/e/src/scripts/cook-ahead.mjs</string><string>--dry-run</string>');
  expect(dry).toContain('<key>StartInterval</key><integer>600</integer>');
  expect(dry).toContain('<key>Nice</key><integer>10</integer>');
  expect(aheadPlist('/e', '/h', true)).toContain('<string>--live</string>');
  expect(dry).toContain('<key>PATH</key><string>/h/Library/pnpm:/opt/homebrew/bin:');
});

test('a red receipt names the error, never the version line a crashed node prints last', () => {
  const crash = ['file:///x/cook-prefill.mjs:310', '      if (failed) throw new Error(failed);', '            ^', '',
    'Error: Promotion refused: build fae4b3 has no cook index for live shards brasscap-mesa', '    at main (file:///x/cook-prefill.mjs:310:23)', '', 'Node.js v24.18.1', ''].join('\n');
  expect(errorLine(crash)).toBe('Error: Promotion refused: build fae4b3 has no cook index for live shards brasscap-mesa');
  expect(errorLine('fatal: could not read\n')).toBe('fatal: could not read');
  expect(errorLine('\n')).toBeUndefined();
});
