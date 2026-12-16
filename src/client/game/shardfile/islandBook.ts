/** A finite product book, shared by entered construction and Explorer readers.
 * Admission performs no reads or allocations. Native ownership is supplied by
 * the caller that later loads the book, never a parked page scope. */
import { parseClientPlan } from '@wildshard/format/clientPlan';
import { resourceScope } from '@wildshard/engine/app/resources';
import type { Scope } from '@wildshard/engine/app/scope';
import type { IslandLibrary } from '../models/islandLibrary';
import type { defineWorldSceneCatalogue } from '../models/worldSceneCatalogue';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { preflightWorldAssembly, type AssemblyRow } from './worldAssemblyPreflight';
import { bakedBookSection } from './bookSections';

const books = new WeakMap<ShardFolder, Map<string, {
  readonly root: unknown; readonly row: string; readonly owners: Set<Scope>;
  readonly pending: Promise<{ readonly library: IslandLibrary<unknown>; readonly sites: ReturnType<typeof defineWorldSceneCatalogue> }>;
}>>();

/** Resolve the same declared product/id record for either entry order. This
 * uses only the pure plan parser, never recursive whole-plan admission. */
export async function admittedIslandBook(product: ShardFolder, id: string): Promise<{
  readonly library: IslandLibrary<unknown>; readonly sites: ReturnType<typeof defineWorldSceneCatalogue>;
}> {
  const owner = resourceScope();
  const live = (): void => { if (owner.disposed || owner.disposing) throw new Error('Island book caller left'); };
  live();
  const matching = parseClientPlan(product.section('client/plan')).features.filter((row): row is AssemblyRow => row.kind === 'world.assembly' && row.library === id);
  const [row] = matching;
  if (row?.catalogue === undefined || matching.length !== 1) throw new Error('Island book requires one matching assembly');
  preflightWorldAssembly(product, row);
  const root = bakedBookSection(product), recipe = JSON.stringify(row);
  let byId = books.get(product);
  if (byId === undefined) { byId = new Map(); books.set(product, byId); }
  let record = byId.get(id);
  if (record !== undefined && (record.root !== root || record.row !== recipe)) throw new Error('Island book declaration changed');
  if (record === undefined) {
    const catalogue = row.catalogue;
    const pending = (async () => {
      const [{ IslandLibrary }, { defineWorldSceneCatalogue }] = await Promise.all([import('../models/islandLibrary'), import('../models/worldSceneCatalogue')]);
      live();
      if (bakedBookSection(product) !== root) throw new Error('Island book declaration changed during module read');
      const library = new IslandLibrary<unknown>(root, product);
      return product.json<unknown>(catalogue).then(input => ({ library, sites: defineWorldSceneCatalogue(input, product) }));
    })();
    record = { root, row: recipe, pending, owners: new Set() }; byId.set(id, record);
    const current = record, inventory = byId;
    void pending.catch(() => { if (inventory.get(id) === current) inventory.delete(id); });
  }
  const current = record, inventory = byId;
  if (!current.owners.has(owner)) {
    current.owners.add(owner);
    owner.onDispose(() => {
      current.owners.delete(owner);
      if (current.owners.size === 0 && inventory.get(id) === current) inventory.delete(id);
    });
  }
  const value = await current.pending; live();
  if (bakedBookSection(product) !== root) throw new Error('Island book declaration changed during read');
  return value;
}
