/** WASM-HOST H0: every built-in product's shipped script modules (v1 decision modules and v2 modules), as plain
 *  calibration rows (exact admitted bytes, plus the IO dimensions of the first script that binds a v1 module), for the
 *  engine's standalone calibration page. Nothing here installs a level, a host or a binding; a product that ships no
 *  scripts adds no row, one that does not load is reported with its error. */
import type { Scope } from '@wildshard/engine/app/scope';
import type { CalibrationScript } from '@wildshard/engine/calibrate/wasm';
import { catalogueDocument } from '../../../shared/game/grid/catalogueDocument';
import { loadCatalogueFolder } from './runtimeFolder';
import { productCalibrationRows } from './calibrationRows';

export async function calibrationScripts(owner: Scope): Promise<CalibrationScript[]> {
  const rows: CalibrationScript[] = [];
  for (const slug of catalogueDocument().placements.map(row => row.slug).sort()) {
    const product = await loadCatalogueFolder(slug, owner).catch((error: unknown) => error instanceof Error ? error : new Error(String(error)));
    if (product instanceof Error) { rows.push({ product: slug, script: '', module: '', bytes: new Uint8Array(0), states: 0, params: 0, error: product.message }); continue; }
    rows.push(...await productCalibrationRows(slug, product));
  }
  return rows;
}
