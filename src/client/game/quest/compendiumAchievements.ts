/**
 * HOST-AUDIT HA19 (Wave 2): an achievement that counts a compendium filled (`quests/quests` `achievements[].compendium`:
 * its `id`, a `ui/compendium` row, and `reached`, `seen` or `taken`). Its `event` is counted once, the moment every entry
 * of the page's compendium has reached the state (a taken entry has been seen), through the page's achievement counters.
 * It replaces a one-zone quest view host's journal check. A page enters one compendium, its shard's; until it installs,
 * nothing counts. Read off the rows, so the engine reads them on a format pin that has none.
 */
import * as v from 'valibot';
import type { ShardContext } from '../shard/context';
import { enteredCompendium } from '../shardfile/viewPageValues';

/** the page system that counts them */
export const COMPENDIUM_ACHIEVEMENTS_SYSTEM = 'game.quest.compendium-achievements';
const id = v.pipe(v.string(), v.minLength(1), v.maxLength(128));
interface AchievementRow { readonly id: string; readonly event?: string | undefined; readonly compendium?: { readonly id: string; readonly reached: 'seen' | 'taken' } | undefined }
const RowSchema: v.GenericSchema<unknown, AchievementRow> = v.looseObject({ id, event: v.optional(id), compendium: v.optional(v.looseObject({ id, reached: v.picklist(['seen', 'taken']) })) });

/** The achievement rows that count a compendium (none on a format that has no such field). */
export function compendiumAchievementRows(quests: unknown): readonly { readonly id: string; readonly event: string; readonly reached: 'seen' | 'taken' }[] {
  const rows: unknown = typeof quests === 'object' && quests !== null ? Reflect.get(quests, 'achievements') : undefined;
  if (rows === undefined) return [];
  return v.parse(v.array(RowSchema), rows).flatMap(row => {
    if (row.compendium === undefined) return [];
    if (row.event === undefined) throw new Error(`Achievement ${row.id} counts a compendium with no event`);
    return [{ id: row.id, event: row.event, reached: row.compendium.reached }];
  });
}

/** Count each compendium achievement once on this page, through `event` (the page's achievement counters). */
export function installCompendiumAchievements(ctx: ShardContext, event: (name: string, total: number) => void): void {
  const rows = compendiumAchievementRows(ctx.product.shardfile.quests);
  if (rows.length === 0) return;
  const counted = new Set<string>();
  ctx.system({ id: COMPENDIUM_ACHIEVEMENTS_SYSTEM, phase: 'update', run: () => {
    if (counted.size === rows.length) return;
    const state = enteredCompendium(ctx.scope);
    if (state === undefined) return;
    for (const row of rows) {
      if (counted.has(row.id) || !state.def.entries.every(entry => state.reached(entry.id, row.reached))) continue;
      counted.add(row.id); event(row.event, 1);
    }
  } });
}
