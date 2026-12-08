// Meta WASM-HOST H19 (v0.1.126, 12-07): a local cook takes CPU admission the way browser lanes do. Three Driftwood cooks
// (cook-cache-proof and two cook prefills, on 9 cores, under no admission) ran beside v0.1.126's local QA, which overran
// browser-lane.sh's 20 minutes and held the release with "bash exited 1: ETIMEDOUT". A cook now holds a grant from the
// machine's CPU scheduler (cpu-admission.mjs) for its cores, and leaves a browser's four cores beside it, so release QA and
// the browser lanes it waits on keep their room.
import {availableParallelism} from 'node:os';
import {holdCpu} from './cpu-admission.mjs';

/** cpu-admission.py admits a browser while four cores are free; a cook never takes those. */
export const BROWSER_CORES = 4;
/** How many five-minute scheduler waits a cook sits through before it gives up (half an hour). */
export const COOK_CPU_WAITS = 6;

/** The cores a cook asks for: what it wants, never the four a browser needs beside it, and at least one.
 *  @param {number} want @param {number} capacity the scheduler's budget (cpu-admission.py: the machine's cores less two) */
export const cookCpuSlots = (want, capacity) => Math.max(1, Math.min(want, capacity - BROWSER_CORES));

/** Run `work` on a CPU grant for `want` cores; it gets the cores granted. A run that already spends a grant (WS_CPU_SLOTS,
 *  set by a broker or a parent's grant) and a hosted CI runner, which has no scheduler, cook on what they have. While the
 *  work runs WS_CPU_SLOTS names the grant, so runJob bounds every job to it.
 *  @template T @param {number} want @param {(line: string) => void} log @param {(slots: number) => Promise<T>} work
 *  @param {{hold?: typeof holdCpu, env?: NodeJS.ProcessEnv, cores?: number}} [options] @returns {Promise<T>} */
export async function withCookCpu(want, log, work, {hold = holdCpu, env = process.env, cores = availableParallelism()} = {}) {
  if (env.GITHUB_ACTIONS === 'true' || (env.WS_CPU_SLOTS ?? '') !== '') return work(want);
  const slots = cookCpuSlots(want, Math.max(1, cores - 2));
  /** @type {import('./cpu-admission.mjs').CpuLease | undefined} */
  let lease;
  for (let wait = 1; lease === undefined; wait++) {
    try { lease = await hold(slots, {repo: process.cwd()}); } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      if (wait >= COOK_CPU_WAITS || !said.includes('exceeded five minutes')) throw error;
      log(`cook cpu: still waiting for ${String(slots)} cores after ${String(wait * 5)} minutes`);
    }
  }
  const {proof} = lease;
  log(`cook cpu: ${String(proof.slots)} of ${String(proof.capacity)} cores held${proof.queueSeconds >= 1 ? ` after ${String(Math.round(proof.queueSeconds))} s` : ''}`);
  env.WS_CPU_SLOTS = String(proof.slots);
  try { return await work(proof.slots); } finally {
    delete env.WS_CPU_SLOTS;
    await lease.release();
  }
}
