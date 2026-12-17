/** HOST-AUDIT HA7 (G5, lane ha7-3): the painted ground's colour function by id. A product's `look/colour-functions` entry
 * wins; else its `look.materials` graph of that id with a `lowering` (format `ha7-colour-functions` fills it from the
 * section): the painted-terrain host's declaration by name, the graph's sole param as its input, and the lowering's
 * locals and layout, so the generated program text is the section's byte for byte. */
import type { ColourFunctionRow } from '@wildshard/format/colourFunction';
import { loweredColourFunction } from '@wildshard/format/colourLowering';
import type { MaterialEntry } from '@wildshard/format/materials';
import { PAINTED_TERRAIN_COLOUR } from '@wildshard/engine/render/families/paintedTerrain';

/** The ground colour function `id`: the lowered look material's. Throws when the catalogue names none (HA7's delete:
 * `look/colour-functions` is gone; the format's mend fills an old copy's materials). */
export function groundColourFunction(materials: Readonly<Record<string, MaterialEntry>>, id: string): ColourFunctionRow {
  const entry = materials[id];
  if (entry === undefined) throw new Error(`Missing ground colour graph ${id}`);
  if (entry.family !== 'graph' || !('lowering' in entry)) throw new Error(`Ground colour graph ${id} is a look material with no lowering`);
  return loweredColourFunction(entry, PAINTED_TERRAIN_COLOUR);
}
