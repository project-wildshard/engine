// TEST-SPEED TS5 (J255): net-bots was 20-33 s hosted.
// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is shipped bytes.
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import type { NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { PLAYERS, TICK_BUDGET_MS, residentAt, run } from './roomTick';
// oxlint-disable-next-line import/no-nodejs-modules -- A real child validates its actual ancestor without weakening the scheduler's strict ancestry rule.
import { execFileSync } from 'node:child_process';

// P1-E5.2a (MMO-REQUIREMENTS B4, M9): a full room. ENGINE-BENCHMARKS EB15 moved the room and its loop to ./roomTick.ts, a plain
// module the Node tick bench runs too; this file re-exports it so the tests read the same. Set WS_ROOM_REPORT=<file> to keep p95.
export { PLAYERS, WARM, TICKS, TICK_BUDGET_MS, input, percentile, run, type Bot } from './roomTick';
export let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

/** `world` as a cell's room opens it (MP1.2: `{ room: true, near }` runs the seats' held arms, as the box does). */
export async function resident(slug: string, world?: Parameters<typeof residentAt>[2]): Promise<NativeHeadlessResident> {
  return residentAt(builtFolder(slug), rapier, world);
}

/** TEST-SPEED TS5: the 32-player tick proof, moved verbatim; net-bots.test.ts runs Sunscar, net-bots-driftwood.test.ts Driftwood. */
export function roomTickCases(slugs: readonly string[]): void {
test.each(slugs)('32 players on %s hold a 60 Hz tick', async slug => {
  const live = await resident(slug);
  roomEvent(slug, 'start');
  const result = run(live);
  roomEvent(slug, 'end');
  live.dispose();
  const line = `room ${slug} ${PLAYERS} players ${result.creatures} creatures: tick p50 ${result.p50.toFixed(2)} ms, p95 ${result.p95.toFixed(2)} ms, p99 ${result.p99.toFixed(2)} ms, max ${result.max.toFixed(2)} ms, down ${(result.downPerClient / 1024).toFixed(1)} KB/s per client`;
  console.info(line);
  const report = process.env['WS_ROOM_REPORT'];
  // EB15's samples and wire bytes are the bench's; the report keeps its shape.
  const { samples: _samples, wireBytes: _wire, ...facts } = result;
  if (report !== undefined) writeFileSync(report, `${JSON.stringify({ slug, players: PLAYERS, ...facts })}\n`, { flag: 'a' });
  expect(result.moved).toBe(PLAYERS);
  expect(result.tierSkipsPerFrame, 'far entities use their tier').toBeGreaterThan(0);
  expect(result.rowsSeen).toBeGreaterThanOrEqual(PLAYERS - 1); // everyone else, within a client's view of the crowd
  expect(result.p95).toBeLessThan(TICK_BUDGET_MS);
}, 180_000);
}

/** Opt-in observation surrounds the unchanged tick loop. Keep the existing
 * metrics report shape and all original clocks/assertions unchanged. */
function roomEvent(slug: string, phase: 'start' | 'end'): void {
  const report = process.env['WS_ROOM_REPORT'];
  if (report === undefined) return;
  const started = performance.now();
  // The API intentionally accepts strict ancestors, not the caller itself.
  // Its actual child can inspect this worker's still-held file grant.
  const program = `import {ancestorCpuBudget,cpuRoot} from ${JSON.stringify(new URL('../../src/scripts/cpu-admission.mjs', import.meta.url).href)};import {readFileSync} from 'node:fs';import {join} from 'node:path';const budget=ancestorCpuBudget();const state=JSON.parse(readFileSync(join(cpuRoot(),'queue.json'),'utf8'));console.log(JSON.stringify({budget,queuedOwnedPids:state.cpuQueue.filter(row=>row.ownedCommand?.child===null).map(row=>row.pid)}));`;
  const observation: unknown = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', program], {encoding: 'utf8', timeout: 5000}));
  writeFileSync(`${report}.events.jsonl`, `${JSON.stringify({slug, phase, at: Date.now(), pid: process.pid, observationMs: performance.now() - started, observation})}\n`, {flag: 'a'});
}
