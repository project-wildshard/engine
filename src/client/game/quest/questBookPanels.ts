import { declarePanel } from '@wildshard/engine/ui/panel';
import type { IconId } from '@wildshard/engine/ui/icons';
import { parsePanelDefinition } from '@wildshard/format/panelTemplate';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { readableQuestState } from '../../../shared/game/quest/boundState';
import { expandPanelTemplates } from '../ui/panelTemplates';
import type { ShardContext } from '../shard/context';

/** The quest table's lists a `quests` panel reads (HOST-AUDIT HA19, HA28). */
interface QuestTableLists {
  readonly quests: readonly { readonly id: string }[];
  readonly collections?: readonly { readonly id: string; readonly title: string; readonly finds: readonly string[]; readonly rewards: readonly { readonly count: number }[] }[];
  readonly chapters?: readonly { readonly id: string; readonly title: string; readonly quests: readonly string[]; readonly after?: string }[];
}
/** What a quest reads as: its flags and whether it is done; undefined while no quest of that id is installed. */
type QuestRead = (id: string) => { readonly flags: { has: (flag: string) => boolean }; readonly isComplete: boolean } | undefined;
/** A `quests` panel's values: each collection with its finds found, its count and its rewards reached; each chapter with
 *  its quests done, and the chapter in play (the first not done whose `after` is). */
export interface QuestBookValues {
  readonly collections: readonly { readonly id: string; readonly title: string; readonly found: number; readonly of: number; readonly full: boolean;
    readonly finds: readonly { readonly id: string; readonly found: boolean }[]; readonly rewards: readonly { readonly count: number; readonly reached: boolean }[] }[];
  readonly chapters: readonly { readonly id: string; readonly title: string; readonly done: boolean; readonly active: boolean;
    readonly quests: readonly { readonly id: string; readonly done: boolean }[] }[];
}

/** The quest book's values now: a find counts when any of the table's quests holds its flag (one book per player). */
export function questBookValues(table: QuestTableLists, quest: QuestRead): QuestBookValues {
  const states = table.quests.map(row => quest(row.id)).filter(state => state !== undefined);
  const has = (flag: string): boolean => states.some(state => state.flags.has(flag));
  const collections = (table.collections ?? []).map(row => {
    const finds = row.finds.map(id => ({ id, found: has(id) })), found = finds.filter(find => find.found).length;
    return { id: row.id, title: row.title, found, of: finds.length, full: found >= finds.length, finds,
      rewards: row.rewards.map(reward => ({ count: reward.count, reached: found >= reward.count })) };
  });
  const done = new Map((table.chapters ?? []).map(row => [row.id, row.quests.every(id => quest(id)?.isComplete === true)]));
  let playing = false;
  const chapters = (table.chapters ?? []).map(row => {
    const finished = done.get(row.id) === true, active = !playing && !finished && (row.after === undefined || done.get(row.after) === true);
    if (active) playing = true;
    return { id: row.id, title: row.title, done: finished, active, quests: row.quests.map(id => ({ id, done: quest(id)?.isComplete === true })) };
  });
  return { collections, chapters };
}

/** The `ui/ui` panels over the quest book (`source: quests`). */
function questBookPanels(widgets: readonly UiWidget[]): Extract<UiWidget, { kind: 'panel' }>[] {
  return widgets.filter((row): row is Extract<UiWidget, { kind: 'panel' }> => row.kind === 'panel' && row.source === 'quests');
}
/** Whether any `ui/ui` panel draws over the quest book. */
export function hasQuestBookPanels(widgets: readonly UiWidget[]): boolean { return questBookPanels(widgets).length > 0; }

/**
 * HOST-AUDIT HA19, HA28: a `ui/ui` panel with `source: quests` drawn in the Bag over the quest book's values. A tab row
 * that opens it puts it on its own tab (the row's title, icon and order); with none it is a page of the Finds tab, as a
 * shard's finds were. In the Bag the tab is the frame: the panel's body rows draw into the tab's page (its frame when
 * it has no body). Each draw reads the book afresh, as the Bag draws on open.
 */
export function installQuestBookPanels(ctx: Pick<ShardContext, 'product' | 'scope' | 'bag'>, widgets: readonly UiWidget[]): void {
  const rows = questBookPanels(widgets);
  if (rows.length === 0) return;
  const table: QuestTableLists = ctx.product.has('quests/quests') ? ctx.product.section('quests/quests').quests : { quests: [] };
  const slug = ctx.product.slug, values = (): QuestBookValues => questBookValues(table, id => readableQuestState(ctx.scope, slug, id));
  for (const row of rows) {
    const definition = parsePanelDefinition(row.panel), page = definition.body ?? [definition.frame];
    const render = (host: HTMLElement): void => { for (const node of expandPanelTemplates(page, values()).nodes) host.append(declarePanel(node).root); };
    const tab = widgets.find((entry): entry is Extract<UiWidget, { kind: 'tab' }> => entry.kind === 'tab' && entry.panel === row.id);
    if (tab === undefined) { ctx.bag.fragment('finds', { id: row.id, render }); continue; }
    ctx.bag.tab({ id: tab.id, title: tab.title ?? row.id, order: tab.order, ...(tab.icon === undefined ? {} : { icon: tab.icon as IconId }) });
    ctx.bag.fragment(tab.id, { id: row.id, render });
  }
}
