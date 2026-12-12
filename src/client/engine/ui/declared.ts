import { Vector3 } from 'three';
import type { Scope } from '../../../shared/engine/app/scope';
import type { SystemSpec } from '../app/systems';
import type { BossDefinition, BossPresentation } from '../../../shared/engine/ai/BossBrain';
import type { HudVerbs } from '../../../server/engine/level/context';
import { engineString } from '../../../shared/engine/strings';
import { BossBar } from './BossBar';
import type { DiscSpot } from './hudSlots';
import { icon, type IconId } from './icons';
import type { TabFragment } from './tabs';
import type { Binding } from '@wildshard/format/uiWidgets';

/**
 * Declared HUD pieces (SF7f): content describes a marker, a counter, a boss panel, a disc relabel or a text panel as
 * plain data and the engine draws it with the shared HUD's own slots and styles. Every string lands as `textContent`;
 * icons are engine icon ids, never markup. The game validates the data (its format schema) before it reaches here.
 */

/** a label pinned over a world point (the shared `hud.pin` projection) */
export interface DeclaredMarker {
  readonly kind: 'marker'; readonly id: string; readonly label: string; readonly at: readonly [number, number, number];
  /** HOST-AUDIT HA28: what it marks (the pin's look: a quest giver, a quest's target, a place, a waypoint) */
  readonly mark?: 'giver' | 'quest' | 'place' | 'waypoint';
  /** HOST-AUDIT HA28: shown only while this declared bool holds */
  readonly when?: { readonly state: string; readonly scope: 'player' | 'shared' };
}
/** a meter row in the status column, its value read from a declared numeric field */
export interface DeclaredCounter {
  readonly kind: 'counter'; readonly id: string; readonly label: string;
  readonly band: 'band.2' | 'band.3' | 'band.4' | 'band.5'; readonly order: number;
  readonly min: number; readonly max: number; readonly field: string;
}
/** the engraved boss bar, name card and retry card for one encounter */
export interface DeclaredBossPanel {
  readonly kind: 'bossPanel'; readonly id: string; readonly encounter: string; readonly name: string; readonly title: string; readonly retry: string;
  /** HOST-AUDIT HA28: where the bar marks its phases, health shares high to low */
  readonly phases?: readonly number[];
  /** HOST-AUDIT HA28: the sub-line under the bar: a declared field or an engine read */
  readonly sub?: Binding;
  /** HOST-AUDIT HA19: false: the bar shows no phase captions */
  readonly captions?: boolean;
  /** HOST-AUDIT HA19: false: the intro holds no weapons */
  readonly lock?: boolean;
  /** HOST-AUDIT HA19: what the fight's moments say on the page: armed from dormant by a quest, and won */
  readonly on?: { readonly summoned?: BossPanelCue; readonly won?: BossPanelCue };
}
/** HOST-AUDIT HA19: what one boss panel moment says: a toast, a sting and the combat score's intensity */
export interface BossPanelCue { readonly toast?: string; readonly sting?: 'pickup' | 'death' | 'chunk' | 'dawn'; readonly combat?: number }
/** a label (and optional engine icon) on one of the shared touch discs */
export interface DeclaredRelabel { readonly kind: 'relabel'; readonly id: string; readonly spot: DiscSpot; readonly label: string; readonly icon: IconId | null }
/** a text section inside a menu tab */
export interface DeclaredTextPanel { readonly id: string; readonly order: number; readonly paragraphs: readonly string[] }
/** every declared HUD kind the engine draws */
export type DeclaredHud = DeclaredMarker | DeclaredCounter | DeclaredBossPanel | DeclaredRelabel;

/** what a declared boss panel hands the encounter that drives it */
export interface DeclaredBoss {
  readonly presentation: BossPresentation;
  /** the panel's strings in the shape the boss brain shows them */
  readonly definition: Pick<BossDefinition, 'name' | 'title' | 'retryTitle'>;
  /** HOST-AUDIT HA28: where the bar marks its phases, when the panel says */
  readonly marks?: readonly number[];
  /** HOST-AUDIT HA28: the panel's sub-line: what it reads, and the bar's line it shows on */
  readonly sub?: { readonly binding: Binding; readonly show: (text: string) => void };
  /** HOST-AUDIT HA19: the panel's captions, intro hold and moments, as it declares them */
  readonly parts?: Pick<DeclaredBossPanel, 'captions' | 'lock' | 'on'>;
}
/** the shared HUD verbs, frame systems, scope and field reads a declaration set draws with */
export interface DeclaredHudPorts {
  /** the level's shared HUD verbs */
  readonly hud: Pick<HudVerbs, 'pin' | 'widget' | 'relabel'>;
  /** registers the counters' late refresh */
  readonly system: (spec: SystemSpec) => void;
  /** owns the boss panels' DOM */
  readonly scope: Scope;
  /** the current value of a declared numeric field */
  readonly read: (field: string) => number;
  /** where boss panels mount (the HUD root by default) */
  readonly bossRoot?: HTMLElement;
}
/** the mounted pieces by declaration id, for tests and bindings */
export interface DeclaredHudHandles {
  readonly markers: ReadonlyMap<string, HTMLElement>;
  readonly counters: ReadonlyMap<string, HTMLMeterElement>;
  /** keyed by encounter id */
  readonly bosses: ReadonlyMap<string, DeclaredBoss>;
}

/** a drawn counter row: the meter carries the value for assistive tech, the fill and number show it */
interface CounterRow { readonly el: HTMLMeterElement; readonly field: string; readonly fill: HTMLElement; readonly num: HTMLElement; readonly d: DeclaredCounter; shown: number }

/** QA-FEEDBACK 11-19 row 28: a bare <meter> drew as iOS's own blank grey-white bar, its name only in aria-label. A counter
 *  is a status row like VITALS: its label, the HUD's thin bar and its value (a percent for a 0-to-1 span, else n / max). */
function counterRow(d: DeclaredCounter, value: number): { row: HTMLElement; counter: CounterRow } {
  const row = document.createElement('div'); row.className = 'ws-touch-declared-counter ws-touch-row';
  const name = document.createElement('span'); name.className = 'ws-touch-declared-counter-label'; name.textContent = d.label;
  const el = document.createElement('meter'); el.min = d.min; el.max = d.max; el.setAttribute('aria-label', d.label);
  const bar = document.createElement('span'); bar.className = 'ws-touch-declared-counter-bar'; bar.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('i'); bar.append(fill);
  const num = document.createElement('b'); num.className = 'ws-touch-declared-counter-value'; num.setAttribute('aria-hidden', 'true');
  row.append(name, el, bar, num);
  const counter: CounterRow = { el, field: d.field, fill, num, d, shown: Number.NaN };
  paintCounter(counter, value);
  return { row, counter };
}

function paintCounter(c: CounterRow, value: number): void {
  if (value === c.shown) return;
  c.shown = value; c.el.value = value;
  const span = c.d.max - c.d.min, part = span > 0 ? Math.min(1, Math.max(0, (value - c.d.min) / span)) : 0;
  c.fill.style.width = `${String(Math.round(part * 100))}%`;
  c.num.textContent = span <= 1 ? engineString('s_declared_counter_pct', [Math.round(part * 100)])
    : engineString('s_declared_counter_count', [Math.round(value), c.d.max]);
}

/** Draw each declaration on the shared HUD for the scope's life; counters refresh in the late phase. */
export function mountDeclaredHud(list: readonly DeclaredHud[], ports: DeclaredHudPorts): DeclaredHudHandles {
  const markers = new Map<string, HTMLElement>(), counters = new Map<string, CounterRow>();
  const bosses = new Map<string, DeclaredBoss>(), gated: { el: HTMLElement; field: string }[] = [];
  for (const d of list) {
    if (d.kind === 'marker') {
      const el = document.createElement('span'); el.textContent = d.label;
      if (d.mark !== undefined) { el.dataset['mark'] = d.mark; el.classList.add(`ws-mark-${d.mark}`); }
      if (d.when !== undefined) { gated.push({ el, field: d.when.state }); el.hidden = ports.read(d.when.state) === 0; }
      ports.hud.pin(new Vector3(d.at[0], d.at[1], d.at[2]), el); markers.set(d.id, el);
    } else if (d.kind === 'counter') {
      const { row, counter } = counterRow(d, ports.read(d.field));
      ports.hud.widget(d.band, row, d.order); counters.set(d.id, counter);
    } else if (d.kind === 'bossPanel') {
      const bar = ports.bossRoot === undefined ? new BossBar() : new BossBar(ports.bossRoot);
      ports.scope.onDispose(() => { bar.scope.dispose(); });
      bosses.set(d.encounter, { presentation: bar, definition: { name: d.name, title: d.title, retryTitle: d.retry }, ...(d.phases === undefined ? {} : { marks: d.phases }),
        ...(d.sub === undefined ? {} : { sub: { binding: d.sub, show: (text: string) => { bar.setSub(text); } } }),
        ...(d.captions === undefined && d.lock === undefined && d.on === undefined ? {} : { parts: { ...(d.captions === undefined ? {} : { captions: d.captions }),
          ...(d.lock === undefined ? {} : { lock: d.lock }), ...(d.on === undefined ? {} : { on: d.on }) } }) });
    } else ports.hud.relabel(d.spot, d.label, d.icon === null ? '' : icon(d.icon));
  }
  if (counters.size > 0 || gated.length > 0) ports.system({ id: 'engine.declared.counters', phase: 'late', run: () => {
    for (const counter of counters.values()) paintCounter(counter, ports.read(counter.field));
    for (const { el, field } of gated) { const hidden = ports.read(field) === 0; if (el.hidden !== hidden) el.hidden = hidden; }
  } });
  return { markers, counters: new Map([...counters].map(([id, c]) => [id, c.el])), bosses };
}

/** a menu tab section of plain paragraphs */
export function textPanelFragment(d: DeclaredTextPanel): TabFragment {
  return { id: d.id, order: d.order, render: (host) => {
    for (const text of d.paragraphs) { const p = document.createElement('p'); p.textContent = text; host.append(p); }
  } };
}
