// HOST-AUDIT HA28 (G25, format 0.101 `setting-writes.ts`): a `setting` widget's write-back on the authority. A player's page
// sends the choice (the `setting` act: the widget's id and the option's place); this owner checks it against the shard's
// own widget rows and writes, for that player only, the setting's `index` player field (the option's place) and its
// options' quest flags (the chosen option's set, the others' cleared). A choice the rows don't declare is refused and
// counted, never written, and a choice whose index can't be written writes no flag either. The lead's book raises its
// flags on the world's, as every player flag the lead's book takes does. The `writes` string field stays the page's own:
// the wire carries no words yet. The page doesn't send the act until the live wire codec (`@wildshard/wire`) carries it.
import type { SimHost } from '@wildshard/engine/sim';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { questBooks } from '@wildshard/engine/quest/players';
import type { UiWidget } from '@wildshard/format/uiWidgets';

type Setting = Extract<UiWidget, { kind: 'setting' }>;
/** Where an index lands: the declared script state's player field, for one seated player. */
export interface SettingIndexPort { readonly write: (player: string, field: string, value: number) => boolean }

/** A setting that writes back: an index, or a flag on any option. */
const writesBack = (row: Setting): boolean => row.index !== undefined || row.options.some(option => option.flag !== undefined);

/** Install the setting route on `host` for the shard's widgets that write back; none, and the route stays empty. */
export function installSettingWrites(host: SimHost, widgets: readonly UiWidget[], index: SettingIndexPort | undefined): void {
  const settings = new Map(widgets.filter((row): row is Setting => row.kind === 'setting' && writesBack(row)).map(row => [row.id, row] as const));
  if (settings.size === 0) return;
  const claimed = [...settings.values()].flatMap(row => row.options.flatMap(option => option.flag === undefined ? [] : [option.flag]));
  // Codex HA28 r2: the flags are claimed as personal at the first choice, not at startup, so a dormant route (no page
  // sends yet) changes nothing about how the world's flags are seen
  const books = questBooks(host);
  let claim = claimed.length > 0;
  const routes = actRoutes(host);
  routes.setting = (player, id, option) => {
    const row = settings.get(id);
    if (row === undefined || !Number.isInteger(option) || option < 0 || option >= row.options.length || !host.players.has(player)) { routes.refused++; return; }
    // Codex HA28 r3: a refused choice claims nothing
    if (claim) { books.claim(claimed); claim = false; }
    // Codex HA28 r1: an index that can't be written (no script state, no seat yet) refuses the whole choice
    if (row.index !== undefined && index?.write(player, row.index.state, option) !== true) { routes.refused++; return; }
    // the others' flags clear before the chosen one sets, so no listener sees two options chosen at once
    const flags = books.of(player).flags, chosen = row.options[option]?.flag;
    for (const entry of row.options) if (entry.flag !== undefined && entry.flag !== chosen) flags.clear(entry.flag);
    if (chosen !== undefined) flags.set(chosen);
  };
}
