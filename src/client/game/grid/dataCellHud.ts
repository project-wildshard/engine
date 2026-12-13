// SHARD-SOURCE SS-GP3: a data cell's declared HUD and boss panels inside the grid. A one-shard page mounts its `ui` rows
// reading the shard's fields and draws a boss bar per declared boss panel off the wire's encounter rows (`client.ts`,
// `installDeclaredHud`); a grid copy did neither. While the feet stand in the copy its HUD reads the cell server's rows; mid-
// crossing the wire is another cell's, so its counters and bars hold this cell's last word. All of it leaves with the stay.
import type { Scope } from '@wildshard/engine/app/scope';
import type { DeclaredHudHandles } from '@wildshard/engine/ui/declared';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { declaredFields, hasDeclaredHud, installDeclaredHud, pageMode, type DeclaredHudInstall } from '../shardfile/declaredHud';
import { ownedLineFields } from '../shardfile/ownedLines';
import { wirePage } from '../shardfile/wirePage';
import { installDeclaredSettings } from '../shardfile/declaredSettings';
import type { RegionalRuntimePage } from './regionalRuntime';
import { stayContext } from './stayContext';
import { bagMenu } from '../bag/tabs';
import type { Tab } from '@wildshard/format/uiWidgets';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { hasQuestBookPanels, installQuestBookPanels } from '../quest/questBookPanels';
import { hasDeclaredClientPage } from '@wildshard/format/runtimeBinds';

type HudSource = Pick<Shardfile, 'ui' | 'encounters' | 'state' | 'targets' | 'sim' | 'widgets'>;
/** The stay's HUD, Bag, frame clock and boss panels' page: the page's (`enterDataCellHud`), or a test's. */
export type DataCellHudPorts = Omit<DeclaredHudInstall, 'read' | 'encounters' | 'scope'>;

/** Install a copy's declared HUD for one stay in it. `here` says whether the wire is this cell's. */
export function installCellHud(source: HudSource, stay: Scope, here: () => boolean, ports: DataCellHudPorts): DeclaredHudHandles {
  const lines = ownedLineFields(source), held = new Map<string, number>();
  const fields = declaredFields(source, { row: name => (here() ? wirePage.row(name) : undefined),
    line: name => (here() && lines.has(name) && wirePage.client !== null ? wirePage.line(name) : undefined) });
  const read = (name: string): number => {
    const last = here() ? undefined : held.get(name);
    if (last !== undefined) return last;
    const value = fields.named(name);
    if (here()) held.set(name, value);
    return value;
  };
  return installDeclaredHud(source, { ...ports, scope: stay, read, encounters: () => (here() ? wirePage.encounters() : null) });
}

/** The page's install: the HUD on the page's context bound to the stay; a boss intro holds the page's weapons. `product`,
 *  the cell's own folder, also puts its quest book panels in the page's Bag. */
export function enterDataCellHud(source: HudSource, page: Pick<RegionalRuntimePage, 'context' | 'play'>, stay: Scope, instance: string, here: () => boolean,
  assets?: ReadonlyMap<string, Uint8Array>, product?: ShardFolder): void {
  const at = stayContext(page.context, stay, instance, product);
  // HOST-AUDIT HA28: the cell's tab rows shape the page's bag for the stay; the page's come back when the feet leave
  const tabs = (source.widgets ?? []).filter((row): row is Tab => row.kind === 'tab');
  if (tabs.length > 0) bagMenu(page.play.menu).declare(tabs, stay);
  // HOST-AUDIT HA28: the cell's setting widgets, in the game menu's Settings for the stay; a choice goes to the cell's room
  // (a data cell serves the write-back) while the wire is this cell's
  if ((source.widgets ?? []).some(row => row.kind === 'setting')) {
    const lines = ownedLineFields(source), fields = declaredFields(source, { row: name => (here() ? wirePage.row(name) : undefined),
      line: name => (here() && lines.has(name) && wirePage.client !== null ? wirePage.line(name) : undefined) });
    installDeclaredSettings(source.widgets ?? [], { put: (group, els) => page.play.menu.addSettingsSection(group, els), scope: stay,
      read: binding => fields.value(binding.scope, binding.state), send: (id, option) => { if (here()) wirePage.setting(id, option); },
      every: repaint => { at.system({ id: 'game.grid.cell-settings', phase: 'update', run: repaint }); } });
  }
  // HOST-AUDIT HA19/HA28: a `quests` panel over the cell's quest table draws in the Bag (a Finds page with no tab row), as
  // ShardfileClient.play installs it on a one-shard page; a grid page builds no such client
  if (product !== undefined) installQuestBookPanels(at, source.widgets ?? []);
  // HOST-AUDIT HA28: the cell's admitted assets, where its icon atlas image is read, as a one-shard page reads its own
  installCellHud(source, stay, here, { hud: at.hud, bag: at.bag, system: at.system, ...(assets === undefined ? {} : { assets }), ...pageMode(page.context), boss: {
    lock: on => { page.play.weapons.setEnabled(!on); },
    attempt: (boss, outcome) => { at.app.events.emit('boss.attempt', { boss, outcome }); },
    died: then => { at.on('player.died', ({ actor }) => { if (actor === at.app.player) then(); }); } } });
}

/** OF22e2 audit, HOST-AUDIT HA19/HA28: an entered regional home's page installs. A declared client page mounts its `ui` rows,
 *  boss panels, tab rows and quest book panels as a data cell's do (the one-shard page draws them in ShardfileClient). A
 *  compiled client-plan runtime (`runtime` set) keeps the rest to its runtime, but its quest book panels go in the
 *  Bag too: on the one-shard page its data client (mode `full`) puts them there, and the grid builds no such client. They
 *  read the quests its plan binds on `quests`, the entered context's scope, and leave the Bag with the stay. */
export function enterRegionalPageHud(source: HudSource & Pick<Shardfile, 'runtime' | 'questHost'>, page: Pick<RegionalRuntimePage, 'context' | 'play'>,
  stay: Scope, instance: string, assets: ReadonlyMap<string, Uint8Array> | undefined, product: ShardFolder, quests: Scope): void {
  if (hasDeclaredClientPage(source)) {
    if (hasDeclaredHud(source)) enterDataCellHud(source, page, stay, instance, () => true, assets, product);
    return;
  }
  const widgets = source.widgets ?? [];
  if (source.runtime === null || !hasQuestBookPanels(widgets)) return;
  installQuestBookPanels({ product, scope: quests, bag: stayContext(page.context, stay, instance, product).bag }, widgets);
}
