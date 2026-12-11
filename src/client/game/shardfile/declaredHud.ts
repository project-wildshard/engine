// SHARD-SOURCE SS-GP3: a shard's declared fields as its page reads them, and its declared HUD and boss panels, one install for
// a one-shard page (`client.ts`) and a grid data cell (`grid/dataCellHud.ts`), so the grid cannot miss them again.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { BossPanelCue, DeclaredHudHandles } from '@wildshard/engine/ui/declared';
import { BossRowBar, type EncounterRow } from '../boss/barFeed';
import { mountDeclaredUi, type DeclaredUiPorts } from '../shard/declaredUi';
import { installDeclaredIcons } from '../shard/declaredIcons';
import { installThemeFonts } from '../shard/declaredFonts';
import { formatReadout, mountDeclaredWidgets, type WidgetRead } from '@wildshard/engine/ui/widgets';
import { enteredPurse } from '../../../shared/game/loot/Purse';
import { app } from '@wildshard/engine/app/runtime';
import { playerModes } from '@wildshard/engine/player/modes';
import type { ShardContext } from '../shard/context';
import { engineRead, serveRead } from '@wildshard/engine/ui/engineReads';

/** Which book a declared field is in. */
export type FieldScope = 'shared' | 'player';
/** The wire's word on a field: a public shared field's row, a player field's owned line; undefined when it has said none. */
export interface FieldWire { readonly row: (name: string) => number | undefined; readonly line: (name: string) => number | undefined }
/** A source's fields as a page may see them. */
export interface DeclaredFields {
  /** A field a player may see: the wire's word, else its authored default; undefined for a hidden field or a text default. */
  readonly value: (scope: FieldScope, name: string) => number | undefined;
  /** A numeric field by id; a hidden one reads its default. */
  readonly read: (scope: FieldScope, id: number) => number;
  /** A numeric field by name, shared first (a HUD counter's). */
  readonly named: (name: string) => number;
}

/** Whether a source declares any HUD row (markers, counters, Bag panels, boss panels, relabels) or widget row (HA28). */
export const hasDeclaredHud = (source: Pick<Shardfile, 'ui'> & Partial<Pick<Shardfile, 'widgets'>>): boolean => source.ui.length > 0 || (source.widgets?.length ?? 0) > 0;

/** A field a player may see, on this page: the server's row where it sends one. Only public shared fields have rows, so a
 *  player's own stands at its authored default: no such row, and none invented here (RETIRE-FEED A6). */
export function declaredFields(source: Pick<Shardfile, 'state'>, wire: FieldWire): DeclaredFields {
  const value = (scope: FieldScope, name: string): number | undefined => {
    const field = source.state[scope].find((row) => row.name === name);
    if (field === undefined || (scope === 'shared' ? field.privacy !== 'public' : field.privacy === 'host')) return undefined;
    const said = scope === 'player' ? wire.line(name) : wire.row(name);
    if (said !== undefined || typeof field.default === 'string') return said;
    return typeof field.default === 'boolean' ? Number(field.default) : field.default;
  };
  const read = (scope: FieldScope, id: number): number => {
    const field = source.state[scope].find((row) => row.id === id); if (field === undefined) throw new Error('Missing declared state field');
    const said = value(scope, field.name);
    if (said !== undefined) return said;
    if (typeof field.default === 'string') throw new Error('UI requires numeric state'); return typeof field.default === 'boolean' ? Number(field.default) : field.default;
  };
  const named = (name: string): number => {
    const scope = source.state.shared.some((row) => row.name === name) ? 'shared' : 'player', field = source.state[scope].find((row) => row.name === name);
    if (field === undefined) throw new Error('Missing declared counter field');
    return read(scope, field.id);
  };
  return { value, read, named };
}

/** What a boss panel does to the page: hold its weapons through the intro, count an attempt, hear its player die. */
export interface BossPanelPorts {
  readonly lock: (on: boolean) => void;
  readonly attempt: (boss: string, outcome: 'started' | 'won' | 'lost' | 'left') => void;
  readonly died: (then: () => void) => void;
  /** HOST-AUDIT HA19: say a panel moment's cue on the page (its toast, sting and combat score); none where nothing can */
  readonly cue?: (cue: BossPanelCue) => void;
}
/** The HUD's ports, the field reader, the encounter rows (null: hold this frame) and the boss panels' page. */
export interface DeclaredHudInstall extends DeclaredUiPorts {
  readonly encounters: () => readonly EncounterRow[] | null;
  readonly boss: BossPanelPorts;
  /** HOST-AUDIT HA28: the page's admitted assets, where a hashed icon atlas image is read; none on a grid stay */
  readonly assets?: ReadonlyMap<string, Uint8Array>;
  /** HOST-AUDIT HA28: the player's movement mode now, for a mode's declared touch verbs; none on a page without a player */
  readonly mode?: () => string;
  /** HOST-AUDIT HA28: the page player's feet height, for the declared map layers */
  readonly height?: () => number;
}

/** Mount `source.ui` for the ports' scope. C10: a declared boss panel has one driver, its encounter's row (J130), as every
 *  native bar does: its bar, name card and retry. */
export function installDeclaredHud(source: Pick<Shardfile, 'ui' | 'encounters' | 'widgets'> & Partial<Pick<Shardfile, 'rows' | 'state' | 'items'>>, ports: DeclaredHudInstall): DeclaredHudHandles {
  const { encounters, boss, assets, mode, height, ...hud } = ports;
  installDeclaredIcons(source.widgets ?? [], assets ?? null, ports.scope);
  void installThemeFonts(source.widgets ?? [], assets ?? null, ports.scope);
  const handles = mountDeclaredUi(source.ui, hud);
  // HOST-AUDIT HA28: a widget reads a numeric declared field by name, or an engine read its owner serves (engineReads);
  // a text field, or a read no owner serves yet, leaves the widget hidden
  const read: WidgetRead = binding => {
    if (!('state' in binding)) return engineRead(binding.read);
    try { return hud.read(binding.state); } catch {
      // a text field: the wire says no words yet, so a readout shows the field's authored default
      const field = source.state?.[binding.scope].find(row => row.name === binding.state);
      return typeof field?.default === 'string' && field.privacy !== 'host' ? field.default : undefined;
    }
  };
  // HA28: a purse reads the shard's one currency (its loot economy's `currency`) from the purse the loot owner entered
  const coin = source.rows?.loot.flatMap(row => row.economy !== undefined && 'currency' in row.economy && row.economy.currency !== undefined ? [row.economy.currency] : [])[0];
  const currency = (id: string): { name: string; count: number } | undefined => {
    if (coin === undefined || coin.id !== id) return undefined;
    try { return { name: coin.name, count: enteredPurse(ports.scope).coins }; } catch { return undefined; }
  };
  // HA28: a slotbar's slots are the items section's; the item in hand shows on the slot it equips to
  const slots = new Map((source.items?.slots ?? []).map(row => [row.id, row] as const));
  const equips = new Map((source.items?.rows ?? []).flatMap(row => ('equip' in row && typeof row.equip === 'string' ? [[row.id, { slot: row.equip, name: row.ui.name }] as const] : [])));
  const slot = (id: string): { label: string; icon?: string; held: string | null } | undefined => {
    const row = slots.get(id); if (row === undefined) return undefined;
    const holding = app.equipment?.current.row.id, held = holding === undefined ? undefined : equips.get(holding);
    return { label: row.label, ...(row.icon === undefined ? {} : { icon: row.icon }), held: held?.slot === id ? held.name : null };
  };
  mountDeclaredWidgets(source.widgets ?? [], { hud: ports.hud, system: ports.system, scope: ports.scope, read, currency, slot, ...(mode === undefined ? {} : { mode }), ...(height === undefined ? {} : { height }) });
  const panels = [...handles.bosses].map(([id, panel]) => {
    const encounter = source.encounters.find(row => row.id === id);
    if (encounter === undefined) throw new Error(`Boss panel requires its declared encounter: ${id}`);
    // HOST-AUDIT HA19: a panel may show no captions and hold no weapons through the intro, and its fight's two moments may
    // speak: `summoned` (a quest armed it from dormant) and `won`, each heard only as it happens in view (BossRowBar)
    const parts = panel.parts, { cue } = boss, said = (row: BossPanelCue | undefined): (() => void) | undefined => row === undefined || cue === undefined ? undefined : () => { cue(row); };
    const summoned = said(parts?.on?.summoned), won = said(parts?.on?.won);
    const bar = new BossRowBar(panel.presentation, { id, ...panel.definition, phases: encounter.phases.map(phase => ({ at: phase.at, caption: parts?.captions === false ? '' : phase.caption, name: phase.name })), ...(panel.marks === undefined ? {} : { marks: panel.marks }) }, null, {
      ...(parts?.lock === false ? {} : { lock: boss.lock }), attempt: outcome => { boss.attempt(id, outcome === 'died' ? 'lost' : outcome); },
      ...(summoned === undefined ? {} : { summoned }), ...(won === undefined ? {} : { won }) });
    boss.died(() => { bar.playerDied(); });
    return bar;
  });
  // HOST-AUDIT HA28: the boss reads are the fought panel's (the first one fought, as the bars stack)
  const fought = (): BossRowBar | undefined => panels.find(bar => bar.fought !== null);
  if (panels.length > 0) {
    serveRead('boss.name', () => fought()?.name, ports.scope);
    serveRead('boss.health', () => fought()?.fought?.hp, ports.scope);
    serveRead('boss.phase', () => fought()?.phase, ports.scope);
    serveRead('boss.shield', () => { const row = fought()?.fought; return row === undefined || row === null ? undefined : Number(row.shield); }, ports.scope);
  }
  // a panel's sub-line, read as a readout reads: a number, or a read's words
  const subs = [...handles.bosses.values()].flatMap(panel => panel.sub === undefined ? [] : [panel.sub]);
  if (panels.length > 0) ports.system({ id: 'shardfile.boss-panels', phase: 'update', run: dt => {
    const rows = encounters(); if (rows === null) return;
    for (const bar of panels) bar.draw(rows, dt);
    for (const sub of subs) sub.show(formatReadout('number', read(sub.binding)));
  } });
  return handles;
}

/** HOST-AUDIT HA28: the page player's movement mode and feet height, for a mode's declared touch verbs and the map layers;
 *  none before the world has a player. */
export function pageMode(ctx: Pick<ShardContext, 'game'>): { mode?: () => string; height?: () => number } {
  const player = ctx.game.runtime?.world?.player;
  return player === undefined ? {} : { mode: () => playerModes(player).current(), height: () => player.position.y };
}
