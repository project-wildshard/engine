// ZONE-SNAPSHOTS ZS9 (J507): Nalati's live render rows (the mounted figure, the painted shape book and the grass field)
// and their files, read from the live pin.
import { parse, array, object, looseObject, string } from 'valibot';
import { FixedDrawRowsSchema } from '@wildshard/format/fixedDraws';
import { MountedSpecimenSeatSchema } from '@wildshard/format/mountedSpecimenRows';
import { GrassPresentationSchema, type GrassPresentationRows } from '@wildshard/format/fieldPresentation';
import { fixedDraws } from '../../src/client/game/models/fixedDraws';
import { liveBytes, liveJson, liveNamed, liveNames, liveSection } from './livePin';
const NALATI = 'nalati-grasslands';
// HOST-AUDIT HA17 (lane f114-pins2): the mounted figure as the session holds it: inline on the species mount's session
// (Nalati r27), else the file the session names
function mountedFigure(): unknown {
  if (liveNames(NALATI).includes('riding/mounted-figure.json')) return liveJson(NALATI, 'riding/mounted-figure.json');
  const species = (liveSection(NALATI, 'actors/species') as { readonly rows: { readonly species: readonly { readonly mount?: { readonly session?: { readonly figure?: unknown } } }[] } }).rows.species;
  const figure = species.find(row => row.mount?.session !== undefined)?.mount?.session?.figure;
  if (figure === undefined) throw new Error('The pin rides no mounted figure');
  return typeof figure === 'string' ? liveJson(NALATI, figure) : figure;
}
export const MOUNTED_FIGURE = parse(MountedSpecimenSeatSchema, mountedFigure());
const book = parse(FixedDrawRowsSchema, liveJson(NALATI, liveNamed(NALATI, 'models/shape-book.json', 'models/fixed-draws/grasslands.json')));
const files = parse(array(looseObject({file: string()})), book.filter(row => 'file' in row)).map(row => row.file);
/** The painted shapes the shape book names by file, by their product names. */
export const SHAPE_BYTES = new Map(files.map(name => [name, liveBytes(NALATI, name)] as const));
const named = book.find(row => 'file' in row);
if (named === undefined) throw new Error('Nalati names no painted shape');
export const SHAPES = fixedDraws({slug: 'nalati-shapes', file: name => {
  const bytes = SHAPE_BYTES.get(name);
  if (bytes === undefined) throw new Error(`Missing live shape: ${name}`);
  return Promise.resolve(bytes);
}}, [{...named, slot: 'fixture.shape'}]);
await SHAPES.load();
// HOST-AUDIT HA7 (lane f114-pins2): the painted grass as the page reads it (declaredTrailStep.ts): look/post.json's
// `painted`, or, with `looks` on (Nalati r30), `look/look`'s `look.painted`
const painted = liveNames(NALATI).includes('look/post.json') ? liveJson(NALATI, 'look/post.json')
  : {painted: (liveSection(NALATI, 'look/look') as {readonly look: {readonly painted: unknown}}).look.painted};
const post = parse(object({painted: object({grass: object({rows: GrassPresentationSchema})})}), painted);
export const GRASS_ROWS: GrassPresentationRows = post.painted.grass.rows;
export const GRASS_FILES = new Map(liveNames(NALATI).filter(name => name.startsWith('look/grass/')).map(name => [name, liveBytes(NALATI, name)] as const));
