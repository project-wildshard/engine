import { parseFindsCatalogue } from '@wildshard/format/findsCatalogue';
import type { FeatureRowInput } from '../../../shared/game/shardfile/engineFeatureRow';
import { createFindsCatalogue } from '../../../shared/game/bag/findsCatalogue';
import { renderFinds } from '../bag/bag';
import { boundQuestState } from '../../../shared/game/quest/boundState';
import type { ShardContext } from '../shard/context';
import { undeclaredAtlasIcons } from '../shard/declaredIcons';

/** Client-only Bag projection from admitted sticker rows and the actual quest
 * flag owner. Content supplies ids and metadata, never a render/read callback. */
export async function installClientFinds(ctx:ShardContext,input:FeatureRowInput):Promise<void>{
  if(input.kind!=='bag.finds')throw new Error('Invalid finds feature');
  const rows=parseFindsCatalogue(await ctx.product.json<unknown>(input.file)),flags=boundQuestState(ctx.scope,input.quest).flags;
  // HOST-AUDIT HA28: the blob's atlas icons name cells a `ui/ui` icons row declares
  const unknown=undeclaredAtlasIcons(rows.sections.flatMap(section=>section.items.map(item=>item.icon)),ctx.product.shardfile.widgets??[]);
  if(unknown.length>0)throw new Error(`Finds name undeclared atlas icons: ${unknown.join(', ')}`);
  const runtime=ctx.game.runtime,play=runtime?.play;if(runtime===undefined||play===null||play===undefined||ctx.scope.disposed)throw new Error('Finds require their entered page');
  const owned=(id:string):boolean=>{if(!play.owned.kept.has(id))throw new Error('Unknown finds ownership');return play.owned.has(id);};
  for(const section of rows.sections)for(const item of section.items)if('owned' in item)owned(item.owned);
  const catalogue=createFindsCatalogue(rows);
  ctx.bag.fragment('finds',{id:input.id,render:panel=>{renderFinds(panel,catalogue({flags,owned:{has:owned}}),ctx.scope);}});
  runtime.hooks.questFlags=()=>flags.all.slice().sort();
}
