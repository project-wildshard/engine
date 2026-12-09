import { listenTap } from '../input/dom';
import type { Scope } from '../../../shared/engine/app/scope';
import type { UiHandle } from './layers';
import { TabRegistry, type TabSpec, type TabFragment } from './tabs';
import { uiScope, mountUi } from './ownership';
import { installKeyHelp } from './KeyHelp';
import { engineString } from '../../../shared/engine/strings';
import { app } from '../app/runtime';
import type { AppState } from '../app/systems';
import { containMenuInput } from '../input/menuInput';
import type { Action } from '../input/InputService';
/** The in-game menu renders registered data views, settings and feedback.
 * The highest visible layer owns navigation and back; its child scope owns each open session.
 * Tab and fragment registrations keep stable order and return owner disposers.
 */
import { activeLevel } from '../../../shared/engine/level/selection';
import type { FullMap } from './Map';
import { nearestStop } from './mapView';
import { icon, watchIconAtlases, type IconId } from './icons';
import { onReview, reviewUnlocked } from './review';
import { buildMenuSettings, type MenuSettingsState, type SettingsCtx } from './menuSettings';
import type { SettingsGroup } from './settingsTabs';
import { withOwner } from '../../../shared/engine/app/ownership';

type BuiltInTab = 'map' | 'settings' | 'feedback';
export type MenuTab = string;
/** the BAG's tabs are icon tabs, one short word each (E314, Jake's pick board 8 A): MAP · GEAR · FINDS · PACK · FEATS on
 *  every shard (FINDS only where the shard has finds: one zone today; `inventory` is PACK, `achievements` FEATS) */
const TABS: { id: MenuTab; label: string; icon?: IconId }[] = [
  { id: 'map', label: engineString('s_be176b0015c4'), icon: 'map' }, { id: 'settings', label: engineString('s_74a883a037bc') },
]; // SR13: Feedback has no tab of its own; System ▸ Feedback opens its panel while the review inbox is unlocked
/** the two menus (E124): 'pause' holds the engine's own tabs (Settings, Feedback); 'play' the map and every tab the game
 *  registers (its Bag; the game names it: s_b053c961f2ac) — E405: the engine names none of the game's tabs */
export type MenuGroup = 'pause' | 'play';
const PAUSE_TABS: ReadonlySet<MenuTab> = new Set(['settings', 'feedback']);
const groupOf = (tab: MenuTab): MenuGroup => (PAUSE_TABS.has(tab) ? 'pause' : 'play');
/** J245: the engine's menu is SETTINGS (it was PAUSED); the Bag's title is the game's */
const TITLE: Record<MenuGroup, string> = { pause: engineString('s_74a883a037bc'), play: engineString('s_b053c961f2ac') };
/** the menu's keys (Esc is handled apart: it pauses, and closes whatever tab is open) */

/** what a Settings row's "applies when" reads: the weapons you hold now and the shard */
/** row 58 (Jake's A-1.4): nothing under the map's zoom row, so the MAP tab has no hint (it was "Drag to pan · pinch to zoom") */
const HINTS: Record<BuiltInTab, string> & Partial<Record<string, string>> = { map: '', gear: engineString('s_d6a37d4c0ef4'), finds: engineString('s_77fb830f183c'), inventory: engineString('s_f60c27a1ad27'), achievements: engineString('s_b86de6f1d8e0'), settings: engineString('s_de1b7705e971'), feedback: engineString('s_1806a5739ce4') };

/** the weapons as the GEAR tab shows them — read live from Weapons (src/engine/player/Weapons.ts) */
export interface KitEntry { id: string; name: string; ammoLabel: string; ammo: number; magazine: number; reserve: number; equipped: boolean; icon: IconId; melee: boolean; tracers: boolean; huntersEye: boolean }

export interface GameMenuOptions {
  /** The game supplies its presentation title when constructing this level menu. */
  levelName?: string;
  fullMap: FullMap;
  /** Only capabilities used to show applicable Settings rows; the game's own tabs are registered separately. */
  settings: () => Omit<SettingsCtx, 'chunk'>;
  /** more key actions that open a tab (the game's: its `bag` key → its inventory) */
  keys?: Readonly<Partial<Record<Action, MenuTab>>>;
}
/** `locked`: not owned yet — dim, not tappable; `icon`: the card's glyph (default laurel) */
export interface SkinRow { id: string; name: string; blurb: string; worn: boolean; locked?: boolean; icon?: IconId }
const el = (cls: string, html = '', tag = 'div'): HTMLElement => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; return e; };
/** a tab's face: the BAG's are an icon over one short word (E314 board 8 A); PAUSE's stay words */
const tabButton = (label: string, ic?: IconId): HTMLButtonElement => {
  const button = document.createElement('button'); button.className = 'ws-gmenu-tab'; button.type = 'button';
  if (ic) {
    const glyph = el('ws-gmenu-ticon', icon(ic), 'i'), word = el('ws-gmenu-tword', '', 'span');
    glyph.dataset['icon'] = ic; word.textContent = label; button.append(glyph, word);
  } else button.textContent = label;
  return button;
};

export class GameMenu {
  private readonly settingsView: MenuSettingsState = {tabs:undefined,gated:[],debug:null,
    developerTools:null,paintPendingReload:()=>undefined,savePanel:null,controlsPanel:undefined};
  readonly scope: ReturnType<typeof uiScope> = uiScope('GameMenu');
  readonly root: HTMLElement;
  private sheet: HTMLElement;
  private tabBar: HTMLElement;
  private title: HTMLElement;
  private subtitle: HTMLElement;
  private practice = false;
  /** the header bar's two actions (E178): RESUME (PAUSE) / CLOSE (BAG) on the left, EXIT TO MAIN on the right (PAUSE only) */
  private closeBtn: HTMLElement;
  private exitBtn: HTMLElement;
  private panels: Record<BuiltInTab, HTMLElement> & Partial<Record<string, HTMLElement>>;
  private hint: HTMLElement;
  private mapQuest: HTMLElement;
  /** the map's POI · You key: hidden over a practice room's own map (its names are on it, it has no POIs; E353) */
  private mapLegend: HTMLElement;
  private zoomChips: HTMLButtonElement[] = [];
  private zooms: HTMLElement;
  /** the labels the chips show now ("fit,0.25,0.5,1,2"): rebuilt when the map's stops change (the grid's, a one-shard map's) */
  private zoomKey = '';
  private zoomScope: Scope | null = null;
  private _tab: MenuTab = 'settings';
  private layer: UiHandle | null = null;
  private openScope: Scope | null = null;
  private readonly tabsRegistry = new TabRegistry();
  private get _open(): boolean { return this.layer?.active === true; }
  private resumeState: AppState = 'play';
  onOpen?: (tab: MenuTab) => void;
  onClose?: () => void;
  /** The host owns exit: fresh-page hosts navigate; local/practice hosts close their menu. */
  onExit?: () => void;
  onFeedbackTab?: (panel: HTMLElement) => void;
  /** where onFeedbackTab draws the composer: under the feedback panel's back bar (SR13) */
  private readonly feedbackSlot: HTMLElement;
  /** may a key open the menu now — the HUD says: in the world, no composer up (`hud.menu = …` sets it); closed until then */

  /** the Settings rows that apply only sometimes (E130: hidden, not greyed, when they do not apply) — see `applies()` */
  /** pause ▸ Settings's categories: a rail + one pane on a desktop (J10 layout A), one column on a phone */
  /** the Settings card (its title, then every section) and the sections the game added to it (`addSettingsSection`) */
  private readonly sectionRefresh = new Set<() => void>();

  private opts: GameMenuOptions;
  constructor(opts: GameMenuOptions) {
    this.opts = opts;
    const levelName = this.opts.levelName ?? '';
    this.levelName = levelName;
    this.root = el('ws-gmenu');
    this.root.inert = true; // closed until open()
    this.sheet = el('ws-gmenu-sheet ws-glass');
    // E178 (the user: "[resume] PAUSED {dev} [exit to main] … keeps the two main actions at the top static so you dont
    // have to scroll back to top"): the header bar is the menu's one row of actions, pinned above the tabs and the panel.
    // The left button goes back to play in both menus (RESUME / CLOSE); EXIT TO MAIN, the pause menu's only, sits on the
    // right, so a thumb that dismisses the BAG at the top-left never lands on the exit in the PAUSE menu
    this.sheet.innerHTML = engineString('s_1856a8fac1fd', ['']);
    this.tabBar = el('ws-gmenu-tabs');
    for (const t of TABS) {
      const b = tabButton(t.label, t.icon); b.dataset['tab'] = t.id;
      listenTap(this.scope, b, () => this.select(t.id));
      this.tabBar.append(b);
    }
    this.sheet.append(this.tabBar);
    const body = el('ws-gmenu-body');
    this.panels = { map: el('ws-gmenu-panel map'), settings: el('ws-gmenu-panel ws-gmenu-svpanel'), feedback: el('ws-gmenu-panel scroll') };
    // SR13: the composer's panel opens from System ▸ Feedback; its back bar returns to System (the tabs keep their tab)
    const feedbackBack = el('ws-gmenu-unlock ws-gmenu-fbback', '', 'button') as HTMLButtonElement; feedbackBack.type = 'button';
    feedbackBack.textContent = engineString('s_st_feedback_back');
    listenTap(this.scope, feedbackBack, () => { this.select('settings'); });
    this.feedbackSlot = el('ws-gmenu-fbslot');
    this.panels.feedback.append(feedbackBack, this.feedbackSlot);
    for (const p of Object.values(this.panels)) { if (p === undefined) continue; if (p.classList.contains('scroll')) p.dataset['scroll'] = ''; body.append(p); } // index.html swallows touchmove outside [data-scroll]
    this.sheet.append(body);
    this.hint = el('ws-gmenu-hint');
    this.sheet.append(this.hint);
    this.root.append(this.sheet);
    mountUi(this.root, this.scope, document.body);

    // ── MAP: the FullMap canvas lives inside this panel (Map.ts embedded mode) ──
    // row 58 (Jake's A-1.4, J499's 1.3): the map is the panel's full width and 1.3 times as tall, the zoom row and the key under it and
    // nothing below. The map has no name line of its own: the header's subtitle names the zone, or a practice room (MN10)
    // QA 11-23-b row 16 (polish board, Quest A): the card is one line, the objective; a tap opens its chapter and hint
    this.mapQuest = el('ws-gmenu-mapquest');
    listenTap(this.scope, this.mapQuest, () => { this.mapQuest.toggleAttribute('data-open'); });
    const frame = el('ws-gmenu-mapframe');
    opts.fullMap.mount(frame);
    const foot = el('ws-gmenu-mapfoot');
    this.zooms = el('ws-gmenu-zooms');
    this.mapLegend = el('ws-gmenu-legend', engineString('s_dd35e28aa4b1', [icon('poi'), icon('you')]));
    foot.append(this.zooms, this.mapLegend);
    this.panels.map.append(this.mapQuest, frame, foot);
    opts.fullMap.onZoom = () => this.syncZoom();

    // ── SETTINGS ──


    // close: the CLOSE button, the backdrop (desktop habit), Esc
    const closeBtn = this.sheet.querySelector<HTMLElement>('.ws-gmenu-close'); if (!closeBtn) throw new Error('GameMenu: no .ws-gmenu-close');
    const exitBtn = this.sheet.querySelector<HTMLElement>('.ws-gmenu-exit'); if (!exitBtn) throw new Error('GameMenu: no .ws-gmenu-exit');
    const title = this.sheet.querySelector<HTMLElement>('.ws-gmenu-title'); if (!title) throw new Error('GameMenu: no .ws-gmenu-title');
    const subtitle = this.sheet.querySelector<HTMLElement>('.ws-gmenu-sub'); if (!subtitle) throw new Error('GameMenu: no .ws-gmenu-sub');
    this.title = title; this.subtitle = subtitle; this.closeBtn = closeBtn; this.exitBtn = exitBtn;
    this.subtitle.textContent = levelName;
    listenTap(this.scope, closeBtn, () => { this.close(); });
    listenTap(this.scope, exitBtn, () => {
      if (this.onExit !== undefined) this.onExit();
      else this.close(true);
    }); // A page exit must not dispose menu scopes before its host can navigate.
    this.scope.listen(this.root, 'pointerdown', (e) => { if (e.target === this.root) this.close(); });
    containMenuInput(this.root, this.scope);
    const toggle = (tab: MenuTab): void => {
      if (!this._open && app.state !== 'play' && app.state !== 'practice') return;
      if (app.ui.blocking && this.layer?.top !== true) {
        if (!app.ui.topYields) return;
        app.ui.back(); // E385: PAUSE over an NPC's dialogue closes it, then opens the menu
        if (app.ui.top !== 'hud') return; // another overlay was under it
      }
      this.toggle(tab);
    };
    app.input.bind('pause', () => { toggle('settings'); }, this.scope);
    app.input.bind('map', () => { toggle('map'); }, this.scope);
    app.input.bind('tab', () => {
      if (app.input.consume('tab')) this.close();
    }, this.scope, () => this.layer?.top === true && groupOf(this._tab) === 'play');
    for (const [action, tab] of Object.entries(opts.keys ?? {}) as [Action, MenuTab | undefined][]) if (tab !== undefined) app.input.bind(action, () => { toggle(tab); }, this.scope);
    this.scope.listen(window, 'resize', () => { if (this._open && this._tab === 'map') opts.fullMap.fit(); });
    this.select('settings');
    // HOST-AUDIT HA28: a tab glyph naming a declared atlas cell draws again when its atlas arrives (the bag can register
    // its tabs before the HUD installs the shard's atlas)
    this.scope.onDispose(watchIconAtlases(() => {
      for (const glyph of this.tabBar.querySelectorAll<HTMLElement>('.ws-gmenu-ticon[data-icon]')) {
        const id = glyph.dataset['icon'];
        if (id?.includes(':') === true) glyph.innerHTML = icon(id as IconId);
      }
    }));
    this.syncReview(); onReview(() => this.syncReview());
    installKeyHelp(this.scope); // F1 or / during play: the live key bindings (E419), on every level
  }

  /** the feedback panel opens only while the review inbox is unlocked (System ▸ Feedback, SR13) */
  private syncReview(): void {
    if (!reviewUnlocked() && this._tab === 'feedback') this.select('settings');
    else this.syncTabs();
  }
  /** which tabs show: only the open group's (one tab = no bar: Settings, and its feedback panel, have none) */
  private syncTabs(): void {
    const group = groupOf(this._tab);
    const playTabs = new Set(['map', ...this.tabsRegistry.registeredTabs.map((tab) => tab.id)]);
    let shown = 0;
    for (const b of this.tabBar.children) {
      const d = (b as HTMLElement).dataset, id = d['tab'];
      const g = d['group'] ?? (id === undefined ? 'play' : groupOf(id)); // an action tab carries its group
      const shownHere = id === undefined || groupOf(id) !== 'play' || playTabs.has(id);
      const on = shownHere && g === group && !(id === 'map' && this.noMap);
      (b as HTMLElement).hidden = !on;
      if (on) shown++;
    }
    this.tabBar.hidden = shown <= 1;
    this.tabBar.classList.toggle('icons', group === 'play');
    this.title.textContent = this.practice && group === 'pause' ? engineString('s_d3857b12b4ce') : TITLE[group];
    // E178: the PAUSE menu leaves to the title from its header; the BAG only closes
    const pause = group === 'pause';
    this.closeBtn.textContent = pause ? engineString('s_d640c7421da0') : engineString('s_7d9eb7acb13e');
    this.exitBtn.hidden = !pause;
    // E176: the build pill shows over the PAUSE menu (not the BAG), so the root says which one is up
    this.root.classList.toggle('pause', pause);
    // MAP-NEXT MN15 (QA 11-19 row 59): the play group's A sheet (short header, full-width tabs, the bottom band) is its own
    // class, so neither PAUSE nor the title's Settings (BootSettings, the same .ws-gmenu sheet) takes it
    this.root.classList.toggle('play', !pause);
    this.root.classList.toggle('ws-gmenu-svmenu', pause); // J245: SETTINGS is wider than PAUSED was
    window.dispatchEvent(new Event('ws-menu'));
  }

  get isOpen(): boolean { return this._open; }
  get inPractice(): boolean { return this.practice; }
  /** a practice room without a map of its own: no MAP tab (the shard's terrain is not where you are). The arena and the
   *  playgrounds bring their own (Minimap.setRoom, E321), so their MAP tab shows the room */
  private get noMap(): boolean { return this.practice && !this.opts.fullMap.hasRoom; }

  /** The arena keeps Settings and Feedback but never presents the shard's terrain map (its MAP tab is the room's own,
   *  E321). A feature playground (E307) is a practice room too: `room` names it under the title (the arena's is
   *  "Training arena"). */
  setPractice(active: boolean, room = 'Training arena'): void {
    this.practice = active; this.room = room;
    this.root.classList.toggle('practice', active);
    this.syncName();
    this.exitBtn.innerHTML = active ? engineString('s_36c97383811d') : engineString('s_2c5e5026f627');
    this.exitBtn.setAttribute('aria-label', active ? engineString('s_084735ce4470') : engineString('s_83b2c11883e2'));
    if (active && this._tab === 'map' && this.noMap) this.select('settings'); else this.syncTabs();
  }

  /** The place named under the title and over the MAP tab: the level's name, or (the grid, playtest round 3) the shard
   *  whose cell you stand in, as you cross into it. A practice room's name wins while one is up. */
  setLevelName(name: string): void { this.levelName = name; this.syncName(); }
  private levelName: string;
  private room = '';
  private syncName(): void {
    const name = this.practice ? this.room : this.levelName;
    this.subtitle.textContent = name;
  }

  /** pause ▸ Settings ▸ Debug, the grouped registry (E162; the title's Settings mounts the same one, E172) */

  /** the Debug rows' readouts (Shards in memory, E155; debugOptions.ts DEBUG_READOUTS) — only while this menu is open on
   *  Settings; DebugMenu reads only the ones that can be seen (not while the card is folded, E177) */
  private paintMemory(): void {
    if (this._open && this._tab === 'settings') { this.settingsView.debug?.paint(); this.settingsView.developerTools?.paint(); }
  }
  get tab(): MenuTab { return this._tab; }

  open(tab: MenuTab = this._tab): void {
    const selected = this.noMap && tab === 'map' ? 'settings' : this.land(tab);
    this.select(selected);
    if (this._open) return;
    this.resumeState = app.state;
    this.openScope = this.scope.child('open');
    this.layer = app.ui.push('gameMenu', { root: this.root, order: 0, back: () => { this.close(); } }, this.openScope);
    app.setState('paused');
    if (selected === 'settings') this.prepareSettings();
    this.paintMemory();
    this.openScope.interval(2000, () => { this.paintMemory(); }); // while open only (close() stops it)
    this.root.classList.add('show');
    this.root.inert = false;
    window.dispatchEvent(new Event('ws-menu')); // E176: the build pill follows the pause menu
    this.refresh();
    this.applies();
    if (selected === 'map') { this.opts.fullMap.show(); this.renderQuest(); }
    if (selected === 'feedback') this.onFeedbackTab?.(this.feedbackSlot);
    this.onOpen?.(selected);
  }
  /** `silent` = no onClose (exit to the main menu: the HUD handles the world itself) */
  close(silent = false): void {
    if (!this._open) return;
    this.layer?.dispose(); this.layer = null;
    this.openScope?.dispose(); this.openScope = null;
    app.setState(this.resumeState);

    this.root.classList.remove('show');
    window.dispatchEvent(new Event('ws-menu')); // E176
    this.root.inert = true; // faded to opacity 0 but still in the DOM: out of the tab order and the accessibility tree (VoiceOver / XCUITest)
    this.opts.fullMap.hide();
    if (!silent) this.onClose?.();
  }
  toggle(tab: MenuTab): void { if (this._open && this._tab === tab) this.close(); else this.open(tab); }
  /** a BAG tab this shard doesn't have lands on GEAR: no pack (one zone, a second zone) — I / PACK; no feats (a second zone) */
  private land(want: MenuTab): MenuTab {
    if (this.panels[want] === undefined) return 'gear';
    return want;
  }
  select(want: MenuTab): void {
    const tab = this.land(want);
    this._tab = tab; this.settingsView.paintPendingReload();
    for (const b of this.tabBar.children) (b as HTMLElement).classList.toggle('active', (b as HTMLElement).dataset['tab'] === tab);
    for (const [id, p] of Object.entries(this.panels)) p?.classList.toggle('active', id === tab);
    this.hint.textContent = this.hintFor(tab);
    this.syncTabs();
    if (this._open) { if (tab === 'map') { this.opts.fullMap.show(); this.syncZoom(); this.renderQuest(); } else this.opts.fullMap.hide(); }
    if (tab === 'settings') {
      if (this.openScope !== null) this.prepareSettings();
      this.applies();
    }
    this.renderRegisteredTab(tab);
    if (tab === 'feedback' && this._open) this.onFeedbackTab?.(this.feedbackSlot);
  }

  /** re-render the data tabs */
  refresh(): void { for (const tab of this.tabsRegistry.registeredTabs) this.renderRegisteredTab(tab.id); this.syncZoom(); this.hint.textContent = this.hintFor(this._tab); }

  /** the BAG's home: GEAR (the minimap corner's bag button) */
  openBag(): void { this.open('gear'); }

  /** Registered game / kit tabs own all Bag presentation. */
  addTab(spec: TabSpec): () => void {
    if (this.panels[spec.id] !== undefined) throw new Error(`Duplicate UI tab: ${spec.id}`);
    const scope = this.scope.child(`tab.${spec.id}`);
    const off = this.tabsRegistry.tab(spec);
    const panel = el('ws-gmenu-panel scroll'); panel.dataset['scroll'] = '';
    const button = tabButton(spec.title, spec.icon);
    button.type = 'button'; button.dataset['tab'] = spec.id;
    listenTap(scope, button, () => { this.select(spec.id); });
    this.panels[spec.id] = panel;
    this.panels.map.parentElement?.append(panel);
    this.placeTab(button, spec.order ?? 0); this.syncTabs();
    const remove = (): void => { off(); panel.remove(); button.remove(); delete this.panels[spec.id]; if (this._tab === spec.id) this.select('gear'); else this.syncTabs(); };
    scope.onDispose(remove); return () => { scope.dispose(); };
  }
  /** a play tab's place: before the first play tab of a greater order (registered and action tabs, and the map once a row
   *  orders it; an unordered map stays first), else before Settings */
  private placeTab(button: HTMLElement, order: number): void {
    button.dataset['order'] = String(order);
    const before = [...this.tabBar.children].find((child) => {
      const d = (child as HTMLElement).dataset;
      return child !== button && (d['tab'] === 'settings' || d['order'] !== undefined && Number(d['order']) > order);
    });
    this.tabBar.insertBefore(button, before ?? null);
  }
  /** HOST-AUDIT HA28: the MAP tab dressed by the shard's `map` tab row: its title, icon and place among the tabs. */
  dressMap(look: { readonly title?: string; readonly icon?: IconId; readonly order: number }): () => void {
    const button = [...this.tabBar.children].find((child) => (child as HTMLElement).dataset['tab'] === 'map') as HTMLButtonElement | undefined;
    if (button === undefined) throw new Error('GameMenu: no map tab');
    const original = [...button.childNodes], next = button.nextSibling;
    const title = look.title ?? TABS.find((t) => t.id === 'map')?.label ?? '', glyph = look.icon ?? 'map';
    const face = tabButton(title, glyph);
    button.replaceChildren(...face.childNodes);
    this.placeTab(button, look.order); this.syncTabs();
    return () => {
      if (this.scope.disposed) return;
      button.replaceChildren(...original); delete button.dataset['order'];
      this.tabBar.insertBefore(button, next?.parentNode === this.tabBar ? next : this.tabBar.firstChild); this.syncTabs();
    };
  }
  /** HOST-AUDIT HA28: a play tab that runs an owner's action (a book, a declared panel) instead of showing a panel here.
   *  The owner says what becomes of the menu: a book closes it and resumes play itself, a panel opens over it. */
  addActionTab(spec: { readonly id: string; readonly title: string; readonly icon?: IconId; readonly order: number }, run: () => void): () => void {
    const scope = this.scope.child(`action.${spec.id}`);
    const button = tabButton(spec.title, spec.icon);
    button.dataset['action'] = spec.id; button.dataset['group'] = 'play';
    listenTap(scope, button, () => { run(); });
    this.placeTab(button, spec.order); this.syncTabs();
    scope.onDispose(() => { button.remove(); if (!this.scope.disposed) this.syncTabs(); });
    return () => { scope.dispose(); };
  }
  addTabFragment(tab: string, fragment: TabFragment): () => void {
    const panel = tab === 'pack' ? 'inventory' : tab === 'feats' ? 'achievements' : tab;
    const off = this.tabsRegistry.fragment(panel, fragment); this.syncTabs();
    return () => { off(); this.syncTabs(); };
  }
  private renderRegisteredTab(tab: MenuTab): void {
    const panel = this.panels[tab];
    if (panel !== undefined && this.tabsRegistry.registeredTabs.some((row) => row.id === tab)) {
      panel.replaceChildren(); this.tabsRegistry.render(tab, panel);
    }
  }
  private hintFor(tab: MenuTab): string {
    // a practice room's map is fitted to the frame and doesn't pan (Map.ts update): the pinch is all it takes
    if (tab === 'map' && this.opts.fullMap.hasRoom) return engineString('s_room_map_hint');
    return this.tabsRegistry.registeredTabs.find((row) => row.id === tab)?.hint ?? HINTS[tab] ?? '';
  }
  /** the quest card over the map: chapter title, the full objective, its sub-steps (the HUD shows only the short chip, E51) */
  private renderQuest(): void {
    const q = this.opts.fullMap.quest;
    this.mapQuest.hidden = q === null || q.objective === '';
    if (!q) return;
    const title = el('ws-gmenu-mapquest-title'), objective = el('ws-gmenu-mapquest-obj'), hint = el('ws-gmenu-mapquest-hint');
    const text = el('ws-gmenu-mapquest-text'), more = el('ws-gmenu-mapquest-more');
    text.textContent = q.objective; more.setAttribute('aria-hidden', 'true');
    title.textContent = q.title; objective.append(document.createElement('i'), text); hint.textContent = q.hint;
    if (q.title !== '' || Boolean(q.hint)) objective.append(more); // ▾ only when there is more to open
    this.mapQuest.replaceChildren(objective, title); if (q.hint) this.mapQuest.append(hint);
  }

  private syncZoom() {
    const map = this.opts.fullMap, z = map.zoom;
    this.mapLegend.hidden = map.hasRoom;
    const stops = map.stops, key = stops.map((stop) => stop.label).join(',');
    if (key !== this.zoomKey) {
      this.zoomKey = key;
      this.zoomScope?.dispose();
      const scope = this.zoomScope = this.scope.child('zooms');
      this.zoomChips = stops.map((stop) => {
        const text = stop.label === 'fit' ? engineString('s_map_fit') : engineString('s_03a5f0ef36b4', [stop.label]); // MN18: fit · 0.25× · …
        const b = el('ws-gmenu-zoom', text, 'button') as HTMLButtonElement;
        b.type = 'button'; b.dataset['z'] = String(stop.label);
        listenTap(scope, b, () => { map.setZoom(stop.zoom); this.syncZoom(); });
        return b;
      });
      this.zooms.replaceChildren(...this.zoomChips);
    }
    // the nearest stop's chip is lit, so it follows a pinch (MAP-NEXT MN8) and names the stop the pinch settles on
    const near = stops.length > 0 ? nearestStop(stops, z) : null;
    for (const [i, b] of this.zoomChips.entries()) b.classList.toggle('active', stops[i] === near);
  }

  // ── SETTINGS ──
  /** builds Settings (J245, layout A: menuSettings.ts and settingsTabs.ts): the Bag's tab bar over GRAPHICS · SOUND ·
   *  CONTROLS · SAVES · SYSTEM, and DEV in Developer mode. Graphics now holds the boot-time picks too (they apply on reload) */
  private readonly pendingSettings = new Set<() => void>();
  private buildSettings(): void {
    if (this.scope.disposed) return;
    withOwner(this.scope, () => buildMenuSettings({ scope: this.scope, panel: this.panels.settings, hint: this.hint, tab: () => this._tab,
      openFeedback: () => { if (reviewUnlocked()) this.select('feedback'); } }, this.settingsView));
    for (const install of this.pendingSettings) install();
    this.applies();
  }
  private prepareSettings(): void {
    if (this.settingsView.tabs !== undefined) return;
    this.buildSettings();
  }
  /** A section the game adds to Settings: its rows join `group` of a tab (settingsTabs.ts GROUPS; the game's shard cards
   *  are 'saves.game', G83). `first` puts them at the top of the group; `refresh` runs on every open, before the rows are
   *  shown. Graphics controls register through graphicsControls.ts instead. Returns the disposer; the menu's scope disposes it too. */
  addSettingsSection(group: SettingsGroup, els: readonly HTMLElement[], opts: { first?: boolean; refresh?: () => void } = {}): () => void {
    const tabs = this.settingsView.tabs;
    if (tabs === undefined) {
      let release = (): void => undefined, forget = (): void => undefined;
      let live = true;
      const install = (): void => {
        this.pendingSettings.delete(install); forget();
        if (live) release = this.addSettingsSection(group, els, opts);
      };
      this.pendingSettings.add(install);
      const remove = (): void => {
        if (!live) return; live=false;this.pendingSettings.delete(install);forget();release();
      };
      forget=this.scope.capture('disposers',remove);
      return remove;
    }
    tabs.put(group, els, opts.first === true);
    const refresh = opts.refresh;
    if (refresh !== undefined) this.sectionRefresh.add(refresh);
    let live = true;
    let forget: () => void = () => undefined;
    const remove = (): void => {
      if (!live) return; live = false; forget(); // SF57: an early remove drops the menu's hold on `refresh` too
      for (const e of els) { e.hidden = true; e.remove(); }
      if (refresh !== undefined) this.sectionRefresh.delete(refresh);
      tabs.sync();
    };
    forget = this.scope.capture('disposers', remove);
    if (this._open) this.applies(); else tabs.sync();
    return remove;
  }
  /** show only the Settings rows that apply now (E130: the weapons you hold, the shard) — every open and every Settings select */
  private applies(): void {
    this.settingsView.savePanel?.refresh();
    this.settingsView.controlsPanel?.refresh();
    for (const refresh of this.sectionRefresh) refresh();
    const c: SettingsCtx = { ...this.opts.settings(), chunk: activeLevel() };
    for (const g of this.settingsView.gated) g.el.hidden = !g.when(c);
    this.settingsView.debug?.applies(c);
    this.settingsView.developerTools?.applies(c);
    this.settingsView.tabs?.sync();
  }
  /** Settings → REVIEW: a password unlocks the review inbox (src/client/engine/ui/review.ts); unlocked, the Quick note switch + LOCK */

}
