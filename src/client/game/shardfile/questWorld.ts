import { parseQuestWorldDocument } from '@wildshard/format/questWorld';
import { questCompositionRows } from '../../../shared/game/quest/tablePageParts';
import type { ShardContext } from '../shard/context';
import { registerQuestPageWorld } from '../../../shared/game/quest/pageResources';
import { entryOwner } from '../../../shared/game/shardfile/entryOwners';

const ended = (ctx: ShardContext): boolean => ctx.scope.disposed || ctx.scope.disposing;
/** Publish admitted static POI anchors and borrow the original ambient owner
 * after ranged preparation and before quest-page composition. */
// HOST-AUDIT HA19 (lane dw-quests, 0.118): the plan row's page file, or the quest table's `pages` row it names
// HOST-AUDIT HA19 (lane dw-quest-rows, D30): the row a page's entry stands names its `pages` row, never a file
export async function prepareQuestWorldEntry(ctx: ShardContext, row: { readonly table: string }, ambient?: string): Promise<void> {
  if (ended(ctx)) throw new Error('Quest world owner has ended');
  const flock = ambient === undefined ? null : entryOwner(ctx.scope, 'ambient', ambient);
  const input = await questCompositionRows(ctx.product, row);
  if (ended(ctx)) throw new Error('Quest world owner ended during read');
  if (ambient !== undefined && entryOwner(ctx.scope, 'ambient', ambient) !== flock) throw new Error('Quest world ambient owner changed during read');
  const rows = parseQuestWorldDocument(input);
  registerQuestPageWorld(ctx.scope, rows.id, { pois: rows.pois, flock });
}
