// @vitest-environment node
// Meta WASM-HOST H19 (v0.1.126): local cooks ran beside release QA under no CPU admission and pushed it past its 20 minutes.
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {BROWSER_CORES, COOK_CPU_WAITS, cookCpuSlots, withCookCpu} from '../src/scripts/cook-cpu.mjs';
import type {CpuLease} from '../src/scripts/cpu-admission.mjs';

const lease = (slots: number, released: string[]): CpuLease => ({proof: {lease: 't', slots, capacity: 10, queueSeconds: 0}, pid: 1,
  lost: new Promise(() => undefined), release: async () => { released.push('released'); }});

test('a cook leaves a browser its cores and never asks for none', () => {
  expect(BROWSER_CORES).toBe(4);
  expect(cookCpuSlots(9, 10)).toBe(6);
  expect(cookCpuSlots(4, 10)).toBe(4);
  expect(cookCpuSlots(9, 3)).toBe(1);
});

test('a local cook runs on its grant, bounds runJob by it, and gives it back', async () => {
  const asked: number[] = [], released: string[] = [], env: NodeJS.ProcessEnv = {}, lines: string[] = [];
  const hold = async (slots: number | 'all') => { asked.push(slots as number); return lease(slots as number, released); };
  const seen = await withCookCpu(9, line => { lines.push(line); }, async slots => ({slots, bound: env['WS_CPU_SLOTS']}), {hold, env, cores: 12});
  expect(asked).toEqual([6]);
  expect(seen).toEqual({slots: 6, bound: '6'});
  expect(env['WS_CPU_SLOTS']).toBeUndefined();
  expect(released).toEqual(['released']);
  expect(lines[0]).toBe('cook cpu: 6 of 10 cores held');
  await expect(withCookCpu(9, () => undefined, async () => { throw new Error('cook failed'); }, {hold, env, cores: 12})).rejects.toThrow('cook failed');
  expect(released).toEqual(['released', 'released']);
});

test('a cook waits out a busy machine, then gives up; CI and a granted parent cook as they are', async () => {
  let tries = 0;
  const busy = async () => { tries++; throw new Error('CPU admission refused (1): CPU admission exceeded five minutes waiting for owned work'); };
  await expect(withCookCpu(4, () => undefined, async () => 'cooked', {hold: busy, env: {}, cores: 12})).rejects.toThrow('five minutes');
  expect(tries).toBe(COOK_CPU_WAITS);
  const never = async (): Promise<CpuLease> => { throw new Error('no grant expected'); };
  expect(await withCookCpu(4, () => undefined, async slots => slots, {hold: never, env: {GITHUB_ACTIONS: 'true'}})).toBe(4);
  expect(await withCookCpu(4, () => undefined, async slots => slots, {hold: never, env: {WS_CPU_SLOTS: '2'}})).toBe(4);
});

// Every script that cooks real zones on this machine takes the grant; these cook only made-up fixtures, or are the box's service.
const FIXTURE_OR_BOX = new Set(['cook-worker.mjs', 'cookVersion.ts', 'packs-contract.mjs', 'cook-cache.proof.ts', 'cook-cache-hosted.proof.mjs']);
test('every local cook script holds a CPU grant', () => {
  const dir = join(import.meta.dirname, '../src/scripts');
  const cooks = readdirSync(dir).filter(name => /\.(?:mjs|ts)$/u.test(name) && !name.endsWith('.d.mts'))
    .filter(name => /createCookWorker\(|runJob\(\{|cookPrefill\(/u.test(readFileSync(join(dir, name), 'utf8')));
  expect(cooks.length).toBeGreaterThan(4);
  expect(cooks.filter(name => !FIXTURE_OR_BOX.has(name) && !readFileSync(join(dir, name), 'utf8').includes('withCookCpu('))).toEqual([]);
});
