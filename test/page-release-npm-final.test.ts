// @vitest-environment node
// QA 11-26 row 90 (J505): npm latest follows production. npmFinal dispatches npm-publish.yml publish_final when npm is behind.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {latestVersion, npmFinal, npmStart, type NpmFinalDeps} from '../src/scripts/page-release/npm-final.mjs';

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
