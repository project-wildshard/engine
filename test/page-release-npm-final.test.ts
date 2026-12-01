// @vitest-environment node
// QA 11-26 row 90 (J505): npm latest follows production. npmFinal dispatches npm-publish.yml publish_final when npm is behind.
import {existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {expect, test} from 'vitest';
import {detach, LATEST_MS, latestVersion, npmFinal, npmStart, proveLatest, type NpmFinalDeps} from '../src/scripts/page-release/npm-final.mjs';

function rig(latest: (string | undefined)[], existing?: number, conclusion = 'success') {
  const calls: string[] = [];
  let clock = 0;
  const deps: NpmFinalDeps = {
    latest: () => { const value = latest.length > 1 ? latest.shift() : latest[0]; calls.push(`latest ${value}`); return Promise.resolve(value); },
    existingRun: tag => { calls.push(`existing ${tag}`); return Promise.resolve(existing); },
    dispatch: tag => { calls.push(`dispatch ${tag}`); return Promise.resolve(41); },
    watch: run => { calls.push(`watch ${run}`); return Promise.resolve(conclusion); },
    log: line => { calls.push(`log ${line}`); },
    sleep: ms => { clock += ms; return Promise.resolve(); },
    now: () => clock, waitMs: 60_000, pollMs: 15_000,
  };
  return {deps, calls};
}

test('npm latest already at the tag dispatches nothing', async () => {
  const {deps, calls} = rig(['0.1.102']);
  await expect(npmFinal('v0.1.102', deps)).resolves.toEqual({version: '0.1.102', already: true});
  expect(calls.some(call => call.startsWith('dispatch'))).toBe(false);
});

test('npm latest behind dispatches publish_final, waits for the run, then reads latest again', async () => {
  const {deps, calls} = rig(['0.1.100', '0.1.100', '0.1.102']);
  await expect(npmFinal('v0.1.102', deps)).resolves.toEqual({version: '0.1.102', run: 41, already: false});
  expect(calls.filter(call => !call.startsWith('log'))).toEqual(['latest 0.1.100', 'existing v0.1.102', 'dispatch v0.1.102', 'watch 41', 'latest 0.1.100', 'latest 0.1.102']);
});

test('an existing publish_final run is reused, never dispatched twice', async () => {
  const {deps, calls} = rig(['0.1.100', '0.1.102'], 7);
  await npmFinal('v0.1.102', deps);
  expect(calls).toContain('watch 7');
  expect(calls.some(call => call.startsWith('dispatch'))).toBe(false);
});

test('a failed run or a version npm never shows refuses', async () => {
  await expect(npmFinal('v0.1.102', rig(['0.1.100'], undefined, 'failure').deps)).rejects.toThrow(/run 41 for v0\.1\.102 ended failure/u);
  await expect(npmFinal('v0.1.102', rig(['0.1.100']).deps)).rejects.toThrow(/run 41 passed but npm latest is 0\.1\.100, not 0\.1\.102/u);
  await expect(npmFinal('0.1.102', rig(['0.1.100']).deps)).rejects.toThrow(/not a release tag/u);
});

// Meta odd jobs 11-30 row 11: v0.1.105's production go-live took 865 s against the page step's 180 s budget, watching
// the npm run it dispatched. Go-live now calls npmStart, which returns the run without waiting; merge-back runs npmFinal.
test('go-live starts publish_final and returns without waiting for the run', async () => {
  const {deps, calls} = rig(['0.1.100']);
  const watchless = {...deps, watch: () => Promise.reject(new Error('go-live must not wait for the npm run'))};
  await expect(npmStart('v0.1.102', watchless)).resolves.toEqual({version: '0.1.102', run: 41, already: false});
  expect(calls.filter(call => !call.startsWith('log'))).toEqual(['latest 0.1.100', 'existing v0.1.102', 'dispatch v0.1.102']);
  const reused = rig(['0.1.100'], 7);
  await expect(npmStart('v0.1.102', reused.deps)).resolves.toEqual({version: '0.1.102', run: 7, already: false});
  expect(reused.calls.some(call => call.startsWith('dispatch') || call.startsWith('watch'))).toBe(false);
  await expect(npmStart('v0.1.102', rig(['0.1.102']).deps)).resolves.toEqual({version: '0.1.102', already: true});
});

test('production go-live in page-release.mjs starts npm latest, never watches it', () => {
  const source = readFileSync(join(import.meta.dirname, '../src/scripts/page-release.mjs'), 'utf8');
  expect(source).toMatch(/npmFinal: channel === 'production' \? async tag => \{\n\s+const started = await npmStart\(tag, npmDeps\);/u);
  expect(source).not.toMatch(/\bnpmFinal\(tag/u);
});

test('npm latest reads the registry dist-tags before the npm CLI, which lagged 15 minutes on v0.1.111 (FER22)', async () => {
  let viewed = 0;
  const view = () => { viewed += 1; return '0.1.107'; };
  expect(await latestVersion(() => Promise.resolve({latest: '0.1.111', next: '0.1.111-next.a1cf831c'}), view)).toBe('0.1.111');
  expect(viewed).toBe(0);
  expect(await latestVersion(() => Promise.reject(new Error('offline')), view)).toBe('0.1.107');
  expect(await latestVersion(() => Promise.resolve(undefined), view)).toBe('0.1.107');
  expect(await latestVersion(() => Promise.resolve({}), () => { throw new Error('npm missing'); })).toBeUndefined();
});

// Meta FAST-ENGINE-RELEASE FER37: v0.1.113's merge-back waited 10 minutes for the registry's dist-tags. The merge-back
// now starts the check detached and returns; the check writes its own DONE or RED receipt.
test('the detached check writes DONE once npm latest names the tag, RED after its hour when it never does', async () => {
  const lines: string[] = [];
  const done = rig(['0.1.112', '0.1.112', '0.1.113']);
  expect(await proveLatest('v0.1.113', () => npmFinal('v0.1.113', done.deps), line => lines.push(line))).toBe(0);
  const never = rig(['0.1.112']);
  let clock = 0;
  const hour: NpmFinalDeps = {...never.deps, now: () => clock, sleep: (ms: number) => { clock += ms; return Promise.resolve(); }};
  delete hour.waitMs;
  expect(await proveLatest('v0.1.113', () => npmFinal('v0.1.113', hour), line => lines.push(line))).toBe(1);
  expect(clock).toBe(LATEST_MS);
  expect(lines).toEqual([
    'DONE v0.1.113 npm latest 0.1.113 (run 41)',
    'RED v0.1.113 npm latest: run 41 passed but npm latest is 0.1.112, not 0.1.113 (meta FAST-ENGINE-RELEASE FER37)',
  ]);
});

test('detach returns before the check ends; the check runs on in its own process with the tag', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'npm-final-detach-')));
  try {
    const script = join(root, 'check.mjs'), out = join(root, 'ran.txt'), log = join(root, 'logs/npm-final.log');
    writeFileSync(script, `await new Promise(done => setTimeout(done, 400));\n(await import('node:fs')).writeFileSync(${JSON.stringify(out)}, process.argv.slice(2).join(' '));\nconsole.log('checked');\n`);
    const pid = detach({tag: 'v0.1.113', root, log, script});
    expect(pid).toBeGreaterThan(0);
    expect(existsSync(out), 'the merge-back never waits for the check').toBe(false);
    for (let i = 0; i < 100 && !existsSync(out); i++) await delay(50);
    expect(readFileSync(out, 'utf8')).toBe('v0.1.113');
    for (let i = 0; i < 40 && !readFileSync(log, 'utf8').includes('checked'); i++) await delay(50);
    expect(readFileSync(log, 'utf8')).toContain('checked');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('release.sh starts the check detached after the merge-back, never the blocking proof', () => {
  const wrapper = readFileSync(join(import.meta.dirname, '../src/scripts/release.sh'), 'utf8');
  expect(wrapper).toContain('node "$here/page-release/npm-final.mjs" "$1" --detach');
  expect(wrapper).not.toMatch(/npm-final\.mjs" "\$1"\n/u);
});
