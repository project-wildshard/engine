/** WASM-HOST H0: one product's shipped script modules as calibration rows, for the standalone calibration page and the
 *  Node-side boundary bench (src/scripts/wasm-bench.ts). Each sim decision module once, with the IO dimensions of the
 *  first script that binds it; then every other Wasm file that admits as ABI v2, with its admitted lane. Pure: it reads
 *  the product's sections and files and installs nothing. */
import type { CalibrationScript } from '@wildshard/engine/calibrate/wasm';
import type { Scope } from '@wildshard/engine/app/scope';
import { ReturnProjectionV2 } from '../../../shared/game/population/returnProjectionV2';
import { parseDecisionScripts } from '@wildshard/format/decisionScripts';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

export async function productCalibrationRows(slug: string, product: Pick<ShardFolder, 'shardfile' | 'has' | 'section' | 'file'>): Promise<CalibrationScript[]> {
  const descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) return [{ product: slug, script: '', module: '', bytes: new Uint8Array(0), states: 0, params: 0, error: 'no admitted output descriptor' }];
  const rows: CalibrationScript[] = [], seen = new Set<string>();
  if (product.has('sim/scripts')) for (const script of parseDecisionScripts(product.section('sim/scripts'))) {
    const file = descriptor.index.files.find(item => item.kind === 'wasm' && item.path === script.module);
    if (seen.has(script.module) || file?.name === undefined) continue;
    seen.add(script.module);
    rows.push({ product: slug, script: script.id, module: script.module, bytes: await product.file(file.name), states: script.state.length, params: Object.keys(script.params).length });
  }
  for (const file of descriptor.index.files) {
    if (file.kind !== 'wasm' || file.name === undefined || seen.has(file.path)) continue;
    const bytes = await product.file(file.name);
    let lane: 'sim' | 'project' | 'view';
    try { lane = admitScriptV2(bytes).lane; } catch { continue; } // v0 and the rest stay out: H0 prices v1 and v2
    seen.add(file.path);
    rows.push({ product: slug, script: '', module: file.path, bytes, states: 0, params: 0, lane });
  }
  return rows;
}

/** A v2 projection module's real host call for the bench: the shipped row's ReturnProjectionV2, asked each signal that
 *  answers an empty observation frame (the rest trap without their fields, so they are counted in the label, not timed). */
export function projectionCalibrationHost(row: { readonly signals: readonly string[] }, bytes: Uint8Array, owner: Scope): CalibrationScript['host'] {
  const projection = new ReturnProjectionV2(row, owner, bytes), signals = row.signals.filter(signal => {
    try { projection.project(signal, {}); return true; } catch { return false; }
  });
  if (signals.length === 0) return undefined;
  return { label: `${String(signals.length)}/${String(row.signals.length)} signals, empty frame`, call: (i) => { projection.project(signals[i % signals.length] ?? '', {}); } };
}
