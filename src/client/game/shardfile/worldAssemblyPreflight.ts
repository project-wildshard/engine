/** HOST-AUDIT HA3: the `world.assembly` row's preflight, apart from the book loader, so whole-plan admission
 * (`clientPlan.ts`) checks a row without importing the loader into every zone's plan. */
import * as v from 'valibot';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { WorldAssemblySchema } from '@wildshard/format/worldAssembly';
import { ResolvedIslandLibrarySchema } from '@wildshard/format/islandLibrary';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { bakedBookSection } from './bookSections';

export type AssemblyRow = Extract<ClientFeatureRow, { kind: 'world.assembly' }>;

/** A `world.assembly` row's whole-plan preflight; only already-admitted section values and file names. */
export function preflightWorldAssembly(product: ShardFolder, row: AssemblyRow): void {
  const assembly = v.parse(WorldAssemblySchema, row.rows), construction = assembly.construction;
  if (row.native !== undefined) {
    if (construction?.prelude === undefined || construction.progress.kind !== 'checkpoints' || construction.root !== undefined || construction.cells !== undefined || construction.publish !== undefined) throw new Error('Native assembly requires its original prelude and checkpoints');
    const files = [construction.prelude.draws, ...assembly.stages.flatMap(stage => stage.kind === 'arena-room' ? 'mode' in stage ? [stage.file] : [stage.files.fight, stage.files.geometry] : [])];
    if (files.some(file => !product.hasFile(file))) throw new Error('Native assembly names no admitted product file');
    return;
  }
  if (construction?.looks === undefined) throw new Error('World assembly requires construction looks');
  for (const look of [...construction.looks.unbound, ...construction.looks.bound]) {
    if (product.shardfile.look.materials[look] === undefined) throw new Error(`World assembly names no look: ${look}`);
  }
  if (row.entered !== undefined) {
    const blocks = product.section('world/scenes').entry?.blocks;
    if (construction.root?.id !== row.entered.root || blocks === undefined || row.entered.blocks.some(id => blocks[id] === undefined || blocks[id].length === 0 || blocks[id].some(step => step.kind !== 'piece'))) throw new Error('Entered assembly requires its declared root and piece-only blocks');
  }
  if (row.library === undefined) {
    if (row.catalogue !== undefined || construction.root === undefined || construction.publish !== undefined || construction.cells !== undefined) throw new Error('Scene assembly requires its root without a library publication or cells');
    if (assembly.stages.some(stage => stage.kind === 'site' || stage.kind === 'rope-deck' || stage.kind === 'rope-chain' || stage.kind === 'ambient-flock' || stage.kind === 'streamed-cover' || stage.kind === 'arena-room')) throw new Error('Scene assembly cannot construct a library or native encounter stage');
    if (assembly.stages.some(stage => stage.kind === 'entry' && stage.rows.some(step => step.kind === 'piece' && step.active !== undefined))) throw new Error('Active pieces require their separate entered binding');
    return;
  }
  if (row.catalogue === undefined) throw new Error('Island book requires its catalogue');
  const book = v.parse(ResolvedIslandLibrarySchema, bakedBookSection(product));
  if (book.id !== row.library || product.section('world/scenes').catalogue !== row.catalogue) throw new Error('Island book identity or catalogue differs');
  if (construction.publish === undefined) throw new Error('Island entry requires construction looks and publications');
  if (new Set(book.draws.map(draw => draw.slot)).size !== book.draws.length) throw new Error('Repeated island fixed draw slot');
  const slots = new Set(book.draws.map(draw => draw.slot));
  if (Object.values(book.collections).some(slot => !slots.has(slot))) throw new Error('Island collection names an undeclared draw');
  for (const name of [book.groups, book.figures, row.catalogue, ...book.draws.flatMap(draw => 'file' in draw ? [draw.file] : [])]) {
    if (!product.hasFile(name)) throw new Error(`Island book names no product file: ${name}`);
  }
}
