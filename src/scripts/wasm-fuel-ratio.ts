// WASM-HOST H2b: v2's precharge over-billing, read on real inputs. v2 charges each acyclic region its whole instruction
// count on entry (shard-format scriptFuelV2.ts), so a call that leaves a region early pays for code it never ran. This
// boots every installed pin that ships a v2 module as a cell (openCellWorld, the room's path) with the engine's own
// hosts, swaps each shipped module for its counting build (test/fixtures/v2Meter.ts: same charges, plus an executed-
// instruction counter) and steps the cell, walking the lead seat over the zone's spawn and creature sites, so herds,
// projections and server views run on what the sim really hands them. It prints charged / executed per module.
//
//   node --import ./src/scripts/bake-loader.mjs src/scripts/wasm-fuel-ratio.ts [--ticks=3600] [--costs=split|path] [--out=<file.json>]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import { meterV2, type V2Call } from '../../test/fixtures/v2Meter.ts';
import { v2SplitCosts } from '../../test/fixtures/v2Split.ts';
import { v2LaneCosts } from '../../test/fixtures/v2Path.ts';
import { builtFolder, runtimeAssets } from '../../test/fixtures/engine-lift/folder.ts';
import { loadRapier } from '../shared/engine/physics/rapier.ts';
import { loadHeadlessFolder } from '../server/host/headlessFolder.ts';
import { openCellWorld } from '../server/host/standalone/cellWorld.ts';
import { SaveStore } from '../shared/engine/saves/store.ts';

const root = resolve(import.meta.dirname, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((s) => { const m = /^--(ticks|out|split|costs)=(.+)$/u.exec(s); if (!m?.[1] || m[2] === undefined) throw new Error(`Unknown argument ${s}`); return [m[1], m[2]]; }));
const ticks = Number(args['ticks'] ?? 3600);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Every installed pin's v2 modules, by sha256. */
const modules = new Map<string, Uint8Array>(), rows = new Map<string, { product: string; lane: string; bytes: number }>();
for (const slug of readdirSync(join(root, 'out')).sort()) {
  const wasm = join(root, 'out', slug, 'blobs/wasm');
  if (!existsSync(wasm)) continue;
  for (const name of readdirSync(wasm)) {
    const bytes = Uint8Array.from(readFileSync(join(wasm, name)));
    let lane: string; try { lane = admitScriptV2(bytes).lane; } catch { continue; }
    const hash = sha256(bytes); modules.set(hash, bytes);
    if (!rows.has(hash)) rows.set(hash, { product: slug, lane, bytes: bytes.length });
  }
}
// --costs=split (H2b's exact runs; --split=1 too) or path (H2c's longest paths and lane splits) re-bills every module
const costs = args['costs'] ?? (args['split'] === '1' ? 'split' : undefined);
const meter = meterV2(modules, costs === 'split' ? () => v2SplitCosts : costs === 'path' ? hash => v2LaneCosts(admitScriptV2(modules.get(hash) ?? new Uint8Array()).lane) : undefined);
const rapier = await loadRapier(readFileSync(join(root, 'public/assets/physics/rapier.wasm')));
const visited: Record<string, number> = {};
try {
  for (const slug of [...new Set([...rows.values()].map(row => row.product))]) {
    const directory = builtFolder(slug), product = await loadHeadlessFolder(directory);
    const world = await openCellWorld({ instance: slug }, { shard: product.shardfile, product, assets: runtimeAssets(product, directory), rapier }, undefined,
      { saves: new SaveStore({ local: null, session: null }), lone: true, wholeSolids: true, pageless: true });
    try {
      // the lead seat visits each live creature in turn (a second at each), so groups near and far wake
      const player = world.host.players.values().next().value, host = world.host;
      if (player === undefined) throw new Error(`${slug}: the cell has no lead seat`);
      let stops = 0;
      for (let tick = 0; tick < ticks; tick++) {
        if (tick % 60 === 0) {
          const list = [...host.entities.values()], at = list[(tick / 60) % Math.max(1, list.length)]?.position;
          if (at !== undefined) { player.position.set(at.x + 6, host.heightAt(at.x + 6, at.z) + 1, at.z); if (player.hasMotor) player.motor.resetAt(player.position); stops++; }
        }
        world.step([]);
      }
      visited[slug] = stops;
    } finally { world.dispose(); }
  }
} finally { meter.restore(); }

const pct = (values: readonly number[], q: number): number => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0; };
const table = [...rows].map(([hash, row]) => {
  const calls: readonly V2Call[] = meter.calls.get(hash) ?? [], work = calls.filter(call => call.entry !== 'ws_init' && !call.trapped && call.executed > 0);
  const ratios = work.map(call => call.charged / call.executed), charged = work.reduce((sum, call) => sum + call.charged, 0), executed = work.reduce((sum, call) => sum + call.executed, 0);
  return { product: row.product, module: hash.slice(0, 8), lane: row.lane, calls: work.length, traps: calls.filter(call => call.trapped).length,
    ratio: executed > 0 ? charged / executed : null, min: ratios.length > 0 ? Math.min(...ratios) : 0, p50: pct(ratios, 0.5), p99: pct(ratios, 0.99), max: ratios.length > 0 ? Math.max(...ratios) : 0,
    chargedP99: pct(work.map(call => call.charged), 0.99), executedP99: pct(work.map(call => call.executed), 0.99),
    /** fuel charges run per 1,000 instructions executed: what a finer split would add to */
    chargesPerK: executed > 0 ? work.reduce((sum, call) => sum + call.charges, 0) / executed * 1000 : 0 };
});
for (const row of table) console.info([row.product.padEnd(18), row.module, row.lane.padEnd(7), String(row.calls).padStart(6), String(row.traps).padStart(3),
  row.ratio === null ? '   -  ' : row.ratio.toFixed(2).padStart(6), row.min.toFixed(2).padStart(6), row.p50.toFixed(2).padStart(6), row.p99.toFixed(2).padStart(6), row.max.toFixed(2).padStart(6),
  String(row.chargedP99).padStart(8), String(row.executedP99).padStart(8), row.chargesPerK.toFixed(1).padStart(6)].join(' '));
if (args['out'] !== undefined) writeFileSync(resolve(args['out']), `${JSON.stringify({ ticks, visited, table }, null, 2)}\n`);
