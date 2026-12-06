/** WASM-HOST H0: the Wasm boundary bench on its own page, for src/scripts/wasm-bench.ts. It reads the shipped modules
 *  the script collected (`/bench/modules.json` rows, each module's bytes at its own `url`), runs only the calibration's
 *  Wasm part (no GPU sweep, no preheat, no level) and posts the reading to `/bench/result`, so a browser the script cannot
 *  drive (the iOS Simulator's Safari) reports by itself. Progress shows in the tab title. */
import { measureWasm, type CalibrationScript } from '@wildshard/engine/calibrate/wasm';
import { Scope } from '@wildshard/engine/app/scope';
import { adoptBuffer } from '@wildshard/engine/core/ownedBuffer';
import { projectionCalibrationHost } from '@wildshard/engine/game/shardfile/calibrationRows';

interface BenchRow extends Omit<CalibrationScript, 'bytes' | 'host'> { readonly url: string; readonly projection?: { readonly signals: readonly string[] } }
const owner = new Scope('wasm-bench');
const BENCH = { owner: 'engine/calibrate', asset: 'wasm-bench', kind: 'scratch' } as const;
const isListing = (value: unknown): value is { rows: BenchRow[] } => typeof value === 'object' && value !== null && Array.isArray(Reflect.get(value, 'rows'));
async function post(body: unknown): Promise<void> {
  await fetch('/bench/result', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
async function run(): Promise<void> {
  try {
    const listed: unknown = await (await fetch('/bench/modules.json')).json();
    if (!isListing(listed)) throw new Error('Bench listing has no rows');
    const rows: CalibrationScript[] = [];
    for (const { url, projection, ...row } of listed.rows) {
      const buffer = adoptBuffer(await (await fetch(url)).arrayBuffer(), BENCH), bytes = new Uint8Array(buffer, 0, buffer.byteLength);
      const host = projection === undefined ? undefined : projectionCalibrationHost(projection, bytes, owner);
      rows.push(host === undefined ? { ...row, bytes } : { ...row, bytes, host });
    }
    const wasm = await measureWasm(rows, (text) => { document.title = text; });
    await post({ ok: true, userAgent: navigator.userAgent, crossOriginIsolated, wasm });
    document.title = 'done';
  } catch (error) {
    await post({ ok: false, userAgent: navigator.userAgent, error: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error) });
    document.title = 'error';
  }
}
void run();
