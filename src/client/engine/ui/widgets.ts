import type { Badge, Banner, Binding, Chip, HudSlot, MapLayer, Meter, ModeVerbs, Plate, Purse, Readout, ShowRule, Slotbar, Theme, UiWidget } from '@wildshard/format/uiWidgets';
import { modeVerbsContext } from '../input/gameplay';
import { declarePlateRange } from './Combat';
import { app } from '../app/runtime';
import { engineBanner, serveRead } from './engineReads';
import type { Scope } from '../../../shared/engine/app/scope';
import { engineString } from '../../../shared/engine/strings';
import type { SystemSpec } from '../app/systems';
import type { HudBand } from './hudSlots';
import { icon } from './icons';

/**
 * HOST-AUDIT HA28 (G25): the HUD widgets a shard declares (`ui/ui` `widgets` rows), drawn in the engine's own look. A row
 * says what a widget shows and which named slot it sits in; the engine places it. This first cut draws the status
 * widgets, `meter`, `readout`, `chip` and `badge`, in the HUD's bands, and says the `banner` moments it tells; the other
 * kinds are listed in `waiting` until they draw.
 */

/** What a widget reads: a declared state field (the player's or the shared world's) or one of the engine's own values.
 *  Undefined: nothing to show yet (an engine read this page does not serve, a field the wire has not said). */
export type WidgetRead = (binding: Binding) => number | string | undefined;
export interface DeclaredWidgetPorts {
  readonly hud: { readonly widget: (band: HudBand, el: HTMLElement, order: number) => void };
  readonly system: (spec: SystemSpec) => void;
  readonly scope: Scope;
  readonly read: WidgetRead;
  /** whether the player is in a fight now (a `show: 'fight'` widget shows only then); never, when absent */
  readonly fighting?: () => boolean;
  /** the engine's moments a `banner` says (the app's events by default) */
  readonly moments?: (on: (moment: Banner['moment']) => void, scope: Scope) => void;
  /** a `ui/strings` key's words (the level's strings by default); undefined: no such key, and the banner keeps quiet */
  readonly say?: (key: string) => string | undefined;
  /** the banner lane (the HUD's, `engineBanner`, by default) */
  readonly banner?: (text: string) => void;
  /** the player's feet height now (m), for the map layers' `place.layer` read; none, when absent */
  readonly height?: () => number | undefined;
  /** the player's movement mode now (`foot`, `ride`, ...), for a mode's `verbs` row; none, when absent */
  readonly mode?: () => string;
  /** a declared equip slot's label and icon, and the name of the item in hand when that item equips to it; undefined:
   *  no such slot, and its slotbar cell stays hidden */
  readonly slot?: (id: string) => { readonly label: string; readonly icon?: string; readonly held: string | null } | undefined;
  /** a currency's name and the player's balance of it; undefined: this page holds none, and its purse row stays hidden */
  readonly currency?: (id: string) => { readonly name: string; readonly count: number } | undefined;
}

/**
 * The moments this engine tells now, from its events: a quest's last step (`quest-complete`) and a boss fight's start
 * (`boss`). `level-up`, `discovered`, `area` and `happening` have no owner that tells them yet.
 */
export function appMoments(on: (moment: Banner['moment']) => void, scope: Scope): void {
  app.events.on('quest.step', ({ step, previous }) => { if (step === null && previous !== null) on('quest-complete'); }, scope);
  app.events.on('boss.attempt', ({ outcome }) => { if (outcome === 'started') on('boss'); }, scope);
}
export interface DeclaredWidgetHandles {
  /** the drawn widgets' rows, by widget id */
  readonly drawn: ReadonlyMap<string, HTMLElement>;
  /** the rows this engine does not draw yet, by id */
  readonly waiting: readonly string[];
}

/** The HUD band each status slot lays out in; a slot not here does not take a meter or readout yet. */
const SLOT_BANDS: Partial<Readonly<Record<HudSlot, HudBand>>> = { status: 'band.2', xp: 'band.1', tracker: 'band.4', chip: 'band.4' };
/** How long a `show: 'change'` widget stays after its value moves (s). */
const CHANGE_LINGER = 3;

interface Drawn {
  readonly row: HTMLElement;
  readonly rule: ShowRule;
  /** paint the current value: null when there is nothing to show yet, else the meter's share of its max (a readout has none) */
  readonly paint: () => number | null | undefined;
  /** the value last painted, to tell a change */
  shown: string;
  changedAt: number;
}

const element = (tag: string, className: string): HTMLElement => { const el = document.createElement(tag); el.className = className; return el; };
const numeric = (value: number | string | undefined): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** One value as its readout says: a number, a percent of 1, seconds as m:ss, the hour of a 24 h clock, or text. */
export function formatReadout(format: Readout['format'], value: number | string | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  if (format === 'percent') return engineString('s_declared_counter_pct', [Math.round(value * 100)]);
  if (format === 'time') { const whole = Math.max(0, Math.floor(value)); return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, '0')}`; }
  if (format === 'clock') { const hours = ((value % 24) + 24) % 24, h = Math.floor(hours), m = Math.floor((hours - h) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
  return String(Math.round(value * 100) / 100);
}

function withIcon(row: HTMLElement, ref: string | undefined): void {
  if (ref === undefined) return;
  const glyph = element('span', 'ws-touch-declared-widget-icon'); glyph.setAttribute('aria-hidden', 'true');
  glyph.innerHTML = icon(ref as Parameters<typeof icon>[0]); row.append(glyph);
}

function meterRow(d: Meter, read: WidgetRead): Drawn {
  const row = element('div', 'ws-touch-declared-counter ws-touch-row ws-touch-declared-widget');
  row.dataset['widget'] = d.id; if (d.tone !== undefined) row.dataset['tone'] = d.tone;
  withIcon(row, d.icon);
  const name = element('span', 'ws-touch-declared-counter-label'); name.textContent = d.label;
  const meter = document.createElement('meter'); meter.min = 0; meter.setAttribute('aria-label', d.label);
  const bar = element('span', 'ws-touch-declared-counter-bar'); bar.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('i'); bar.append(fill);
  const num = element('b', 'ws-touch-declared-counter-value'); num.setAttribute('aria-hidden', 'true');
  row.append(name, meter, bar, num);
  let last = '';
  return { row, rule: d, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
    const value = numeric(read(d.value)), max = typeof d.max === 'number' ? d.max : numeric(read(d.max));
    if (value === undefined || max === undefined || max <= 0) return null;
    const part = Math.min(1, Math.max(0, value / max)), key = `${String(value)}/${String(max)}`;
    if (key !== last) {
      last = key; meter.max = max; meter.value = value; fill.style.width = `${String(Math.round(part * 100))}%`;
      num.textContent = max <= 1 ? engineString('s_declared_counter_pct', [Math.round(part * 100)]) : engineString('s_declared_counter_count', [Math.round(value), max]);
    }
    return part;
  } };
}

function readoutRow(d: Readout, read: WidgetRead): Drawn {
  const row = element('div', 'ws-touch-declared-readout ws-touch-row ws-touch-declared-widget');
  row.dataset['widget'] = d.id;
  withIcon(row, d.icon);
  if (d.label !== undefined) { const name = element('span', 'ws-touch-declared-readout-label'); name.textContent = d.label; row.append(name); }
  const value = element('b', 'ws-touch-declared-readout-value'); row.append(value);
  return { row, rule: d, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
    const said = read(d.value); if (said === undefined) return null;
    const text = formatReadout(d.format, said);
    if (value.textContent !== text) value.textContent = text;
    return undefined;
  } };
}

/** The activity chip: its title, a figure and a sub-line, in the tracker's band, while its `when` holds. */
function chipRow(d: Chip, read: WidgetRead): Drawn {
  const row = element('div', 'ws-touch-declared-readout ws-touch-row ws-touch-declared-widget ws-touch-declared-chip');
  row.dataset['widget'] = d.id; if (d.tone !== undefined) row.dataset['tone'] = d.tone;
  withIcon(row, d.icon);
  const title = element('span', 'ws-touch-declared-readout-label'); title.textContent = d.title;
  const figure = element('b', 'ws-touch-declared-readout-value'), sub = element('small', 'ws-touch-declared-chip-sub');
  row.append(title, figure, sub);
  const said = (binding: Binding | undefined): string => binding === undefined ? '' : formatReadout('number', read(binding));
  return { row, rule: { when: d.when }, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
    const value = said(d.figure), line = said(d.sub);
    if (figure.textContent !== value) figure.textContent = value;
    if (sub.textContent !== line) sub.textContent = line;
    return undefined;
  } };
}

/** The level badge and XP bar: the level, and XP against the next level's mark (the progression reads by default). */
function badgeRow(d: Badge, read: WidgetRead): Drawn {
  const row = element('div', 'ws-touch-declared-counter ws-touch-row ws-touch-declared-widget ws-touch-declared-badge');
  row.dataset['widget'] = d.id;
  const level = element('span', 'ws-touch-declared-counter-label');
  const bar = element('span', 'ws-touch-declared-counter-bar'); bar.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('i'); bar.append(fill);
  const num = element('b', 'ws-touch-declared-counter-value'); num.setAttribute('aria-hidden', 'true');
  row.append(level, bar, num);
  const levelOf = d.level ?? { read: 'progress.level' }, xpOf = d.xp ?? { read: 'progress.xp' }, nextOf = d.next ?? { read: 'progress.xp.next' };
  let last = '';
  return { row, rule: {}, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
    const lv = numeric(read(levelOf)), xp = numeric(read(xpOf)), next = numeric(read(nextOf));
    if (lv === undefined) return null;
    const part = xp === undefined || next === undefined || next <= 0 ? undefined : Math.min(1, Math.max(0, xp / next));
    const key = `${String(lv)}|${String(xp)}|${String(next)}`;
    if (key !== last) {
      last = key; level.textContent = engineString('s_declared_badge_level', [Math.round(lv)]);
      bar.hidden = part === undefined; fill.style.width = `${String(Math.round((part ?? 0) * 100))}%`;
      num.textContent = xp === undefined || next === undefined ? '' : engineString('s_declared_counter_count', [Math.round(xp), Math.round(next)]);
    }
    return part;
  } };
}

/** One purse line: a currency's name and balance, shown a moment after it changes (`show: 'change'`). */
function purseRows(d: Purse, currency: DeclaredWidgetPorts['currency']): Drawn[] {
  return d.currencies.map(id => {
    const row = element('div', 'ws-touch-declared-readout ws-touch-row ws-touch-declared-widget ws-touch-declared-purse');
    row.dataset['widget'] = d.id; row.dataset['currency'] = id;
    const label = element('span', 'ws-touch-declared-readout-label'), value = element('b', 'ws-touch-declared-readout-value');
    row.append(label, value);
    return { row, rule: { show: 'change' }, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
      const held = currency?.(id);
      if (held === undefined) return null;
      const count = String(Math.round(held.count));
      if (label.textContent !== held.name) label.textContent = held.name;
      if (value.textContent !== count) value.textContent = count;
      return undefined;
    } };
  });
}

/** One slotbar cell per declared slot: its icon and label, the item in hand when it equips there (`data-active`). */
function slotRows(d: Slotbar, slot: DeclaredWidgetPorts['slot']): Drawn[] {
  return d.slots.map(id => {
    const row = element('div', 'ws-touch-declared-readout ws-touch-row ws-touch-declared-widget ws-touch-declared-slot');
    row.dataset['widget'] = d.id; row.dataset['slot'] = id;
    const label = element('span', 'ws-touch-declared-readout-label'), value = element('b', 'ws-touch-declared-readout-value');
    let iconed = false;
    row.append(label, value);
    return { row, rule: {}, shown: '', changedAt: Number.NEGATIVE_INFINITY, paint: () => {
      const at = slot?.(id);
      if (at === undefined) return null;
      if (!iconed) { iconed = true; withIcon(row, at.icon); }
      if (label.textContent !== at.label) label.textContent = at.label;
      const held = at.held ?? '';
      if (value.textContent !== held) { value.textContent = held; row.dataset['active'] = String(at.held !== null); }
      return undefined;
    } };
  });
}

/** A theme palette colour's engine tokens: the accent also tints its dim, line and faint washes. */
const PALETTE_TOKENS: Readonly<Record<keyof NonNullable<Theme['palette']>, readonly (readonly [string, number])[]>> = {
  accent: [['--ws-cyan', 1], ['--ws-cyan-dim', 0.55], ['--ws-cyan-line', 0.35], ['--ws-cyan-faint', 0.14]],
  ink: [['--ws-text', 1], ['--ws-text-dim', 0.6]], paper: [['--ws-glass', 0.55], ['--ws-glass-deep', 0.78]],
  bad: [['--ws-red', 1]], warn: [['--ws-amber', 1]], good: [['--ws-green', 1]], calm: [['--ws-calm', 1]],
};
const tinted = (hex: string, alpha: number): string => {
  if (alpha === 1) return hex;
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${String(n >> 16 & 255)}, ${String(n >> 8 & 255)}, ${String(n & 255)}, ${String(alpha)})`;
};
/**
 * HA28: the shard's theme on the page for the scope's life: its palette as the engine's colour tokens and its frame as
 * `data-ws-frame` on the root; parts it leaves out keep the engine's. Its fonts load with the shard's assets
 * (`installThemeFonts`).
 */
export function applyTheme(theme: Theme, scope: Scope, root: HTMLElement = document.documentElement): void {
  const before = new Map<string, string>();
  const set = (token: string, value: string): void => { if (!before.has(token)) before.set(token, root.style.getPropertyValue(token)); root.style.setProperty(token, value); };
  for (const [name, hex] of Object.entries(theme.palette ?? {}) as [keyof typeof PALETTE_TOKENS, string | undefined][]) {
    if (hex !== undefined) for (const [token, alpha] of PALETTE_TOKENS[name]) set(token, tinted(hex, alpha));
  }
  const frame = root.dataset['wsFrame'];
  if (theme.frame !== undefined) root.dataset['wsFrame'] = theme.frame;
  scope.onDispose(() => {
    for (const [token, value] of before) { if (value === '') root.style.removeProperty(token); else root.style.setProperty(token, value); }
    if (theme.frame !== undefined) { if (frame === undefined) delete root.dataset['wsFrame']; else root.dataset['wsFrame'] = frame; }
  });
}

/** The HUD band each kind takes when its row names no slot: the chip sits in the tracker's band, the purse in the status one. */
const KIND_BANDS: Partial<Readonly<Record<UiWidget['kind'], HudBand>>> = { chip: 'band.4', purse: 'band.2', slotbar: 'band.3' };
/** HOST-AUDIT HA28: a clock readout in the `mini` slot is the map's own glyph, the sun or the moon on its rim (no text,
 *  the minimap's day badge), so the map draws it, never a HUD band. */
export function mapDrawsReadout(d: UiWidget): boolean {
  return d.kind === 'readout' && d.slot === 'mini' && d.format === 'clock';
}
/** The kinds this engine draws in a HUD band. */
const BAND_KINDS: ReadonlySet<UiWidget['kind']> = new Set(['meter', 'readout', 'chip', 'badge', 'purse', 'slotbar']);

/** Draw the declared widgets this engine draws, for the scope's life; their values refresh in the late phase. */
export function mountDeclaredWidgets(widgets: readonly UiWidget[], ports: DeclaredWidgetPorts): DeclaredWidgetHandles {
  const drawn = new Map<string, Drawn>(), waiting: string[] = [];
  let order = 0;
  const banners = widgets.filter((d): d is Banner => d.kind === 'banner');
  if (banners.length > 0) {
    const say = ports.say ?? (key => app.levelRegistrations.findText(key, app.levelScope ?? undefined));
    const lane = ports.banner ?? (text => { engineBanner(text); });
    (ports.moments ?? appMoments)(moment => {
      for (const d of banners) if (d.moment === moment) { const text = say(d.text); if (text !== undefined) lane(text); }
    }, ports.scope);
  }
  const modes = widgets.filter((d): d is ModeVerbs => d.kind === 'verbs');
  if (modes.length > 0 && ports.mode !== undefined) modeVerbsContext(modes, ports.mode, ports.scope);
  // HA28: the map layers name the band the feet stand in, as the `place.layer` read (the map's own drawing of them waits)
  const layers = widgets.filter((d): d is MapLayer => d.kind === 'mapLayer').sort((a, b) => a.order - b.order);
  const height = ports.height;
  if (layers.length > 0 && height !== undefined) serveRead('place.layer', () => {
    const y = height(); return y === undefined ? undefined : layers.find(layer => y >= layer.from && y < layer.to)?.label;
  }, ports.scope);
  // HA28: a normal-rank plate sets how far the creatures' head bars show; its level, con and status, and the elite and boss
  // plates, wait for creature levels and a status feed on the page
  const plate = widgets.find((d): d is Plate => d.kind === 'plate' && d.rank === 'normal');
  if (plate !== undefined) declarePlateRange(plate.range, ports.scope);
  const theme = widgets.find((d): d is Theme => d.kind === 'theme');
  if (theme !== undefined) applyTheme(theme, ports.scope);
  for (const d of widgets) {
    if (d.kind === 'banner' || d.kind === 'theme' || d === plate || (d.kind === 'verbs' && ports.mode !== undefined) || (d.kind === 'mapLayer' && height !== undefined)
      || mapDrawsReadout(d)) continue;
    const band = 'slot' in d ? SLOT_BANDS[d.slot] : KIND_BANDS[d.kind];
    if (!BAND_KINDS.has(d.kind) || band === undefined) {
      // the look rows (theme, icons) are read elsewhere, settings draw in the menu (declaredSettings.ts); the rest later
      if (d.kind !== 'icons' && d.kind !== 'setting') waiting.push(d.id);
      continue;
    }
    const rows = d.kind === 'meter' ? [meterRow(d, ports.read)] : d.kind === 'readout' ? [readoutRow(d, ports.read)]
      : d.kind === 'chip' ? [chipRow(d, ports.read)] : d.kind === 'badge' ? [badgeRow(d, ports.read)]
      : d.kind === 'purse' ? purseRows(d, ports.currency) : d.kind === 'slotbar' ? slotRows(d, ports.slot) : [];
    for (const row of rows) {
      ports.hud.widget(band, row.row, 30 + order++);
      drawn.set(d.kind === 'purse' || d.kind === 'slotbar' ? `${d.id}:${row.row.dataset['currency'] ?? row.row.dataset['slot'] ?? ''}` : d.id, row);
    }
  }
  // the widgets' own clock: the late phase's steps, for a `show: 'change'` widget's linger
  let now = 0;
  const frame = (dt: number): void => {
    now += dt;
    for (const row of drawn.values()) {
      const part = row.paint(), key = row.row.textContent;
      if (key !== row.shown) { if (row.shown !== '') row.changedAt = now; row.shown = key; }
      const { show = 'always', below, when } = row.rule;
      const gated = when !== undefined && (numeric(ports.read(when)) ?? 0) === 0;
      const hidden = part === null || gated || (show === 'fight' && ports.fighting?.() !== true)
        || (show === 'change' && now - row.changedAt > CHANGE_LINGER) || (below !== undefined && part !== undefined && part > below);
      if (row.row.hidden !== hidden) row.row.hidden = hidden;
    }
  };
  if (drawn.size > 0) { frame(0); ports.system({ id: 'engine.declared.widgets', phase: 'late', run: frame }); }
  return { drawn: new Map([...drawn].map(([id, row]) => [id, row.row])), waiting };
}
