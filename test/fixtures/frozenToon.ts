// HOST-AUDIT HA6/HA7 (lane f114-pins): Driftwood's toon look as the `look/toon` section a pin cooked before the day and
// look repairs held it. Since Driftwood r28 (`looks` on) no pin ships `look/toon`: its look is `look/look` rows and its
// day the `world/days` toon row. So the HA6/HA7 proofs join the look the pinned rows draw back into the section (the
// format's own `toonLookOf`), with its day from the row (`toonSkyOf`) where a proof needs the look's own clock, and run
// the repairs on that. No checked-in snapshot (J507), as Pine's photo look (world-days-sky-parity.test.ts, lane pine-r2).
// oxlint-disable-next-line import/no-nodejs-modules -- Reads the pinned product's sections.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toonLookOf } from '@wildshard/format/lookWorldRows';
import { parseToonLook } from '@wildshard/format/toonLook';
import { daySkyRow, toonSkyOf } from '../../src/shared/game/looks/daySkyInput';
import { builtFolder } from '../../src/test/game/builtFolder';

type Json = Record<string, unknown>;
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const SLUG = 'driftwood-isle';
/** The name the proofs give the joined look. */
export const FROZEN_TOON = `${SLUG} (the toon look its rows draw)`;

/** The pinned product's folder, `look/look` (with the HA7 rows taken out), `world/days`, and the joined `look/toon`:
 *  `bare` as the rows join (no day, HA7 day-from-row), `own` with the row's day put back (the look's own clock, pre-HA6). */
export function frozenToon(): { readonly folder: string; readonly look: Json; readonly days: unknown; readonly bare: Json; readonly own: Json } {
  const folder = builtFolder(SLUG), section = read(join(folder, 'sections/look/look.json')) as { look: Json };
  const days = read(join(folder, 'sections/world/days.json'));
  const bare = toonLookOf(section.look), row = daySkyRow(days, 'toon');
  if (bare === undefined || row === undefined) throw new Error(`${SLUG} draws no toon look from its look/look rows and world/days row`);
  const own = { ...bare, sky: toonSkyOf(row, parseToonLook(bare).sky) };
  const { ground: _ground, backdrop: _backdrop, style, ...rest } = section.look;
  const { fog: _fog, shadows: _shadows, ...lighting } = style as Json;
  return { folder, look: { ...section, look: { ...rest, style: lighting } }, days, bare: structuredClone(bare), own };
}
