// HOST-AUDIT HA28 (G25): the shard's `setting` widgets, drawn in the game menu's Settings as a row of option buttons in the
// group the row names. A choice that writes back (an `index` player field, or an option's quest flag) is for the authority's
// `setting` act (`settingWrites.ts`, wire 1.6 arm 12), which checks it against the same rows and writes that player's field
// and flags; the row shows the index the wire carries, and a fresh pick until the room's answer arrives. A page whose room
// serves no settings (a runtime plan's) is lent no send, and its choices stay its own, as a setting's `writes` string field
// does (the wire carries no words).
import type { Binding, UiWidget } from '@wildshard/format/uiWidgets';
import type { Scope } from '@wildshard/engine/app/scope';
import type { GameMenu } from '@wildshard/engine/ui/Menu';

type SettingsGroup = Parameters<GameMenu['addSettingsSection']>[0];

type Setting = Extract<UiWidget, { kind: 'setting' }>;
export interface DeclaredSettingsPorts {
  /** add rows to a Settings group (the game menu's `addSettingsSection`); returns its release */
  readonly put: (group: SettingsGroup, els: readonly HTMLElement[]) => () => void;
  readonly scope: Scope;
  /** send a choice that writes back to the authority; absent (a room that serves no settings), the choice stays this page's */
  readonly send?: (id: string, option: number) => void;
  /** run `repaint` every frame while the rows live, so the room's index shows when it arrives */
  readonly every?: (repaint: () => void) => void;
  /** a declared field's value (the setting's index, on the wire); undefined: not said yet */
  readonly read: (binding: Extract<Binding, { scope: string }>) => number | string | undefined;
  /** a label's words: a `ui/strings` key's, else the label as written */
  readonly say?: (key: string) => string | undefined;
}

/** Where each setting group sits among the menu's tabs. */
const GROUPS: Readonly<Record<Setting['group'], SettingsGroup>> = { graphics: 'graphics.main', audio: 'sound.volume', controls: 'controls.keys', game: 'system.link' };

/** How many repaints (about two seconds of frames) a sent pick shows before the room's index has said it. */
const PENDING_FRAMES = 120;
const writesBack = (row: Setting): boolean => row.index !== undefined || row.options.some(option => option.flag !== undefined);

/** Draw the setting widgets; the rows a page's Settings shows live as long as `scope`. */
export function installDeclaredSettings(widgets: readonly UiWidget[], ports: DeclaredSettingsPorts): void {
  const settings = widgets.filter((row): row is Setting => row.kind === 'setting');
  const say = (text: string): string => ports.say?.(text) ?? text;
  for (const row of settings) {
    const back = writesBack(row), index = row.index;
    const fallback = Math.max(0, row.options.findIndex(option => option.id === row.default));
    let chosen: number | undefined, pending: { option: number; frames: number } | undefined;
    const said = (): number | undefined => {
      const value = index === undefined ? undefined : ports.read({ state: index.state, scope: 'player' });
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < row.options.length ? value : undefined;
    };
    // Codex HA28 r2: with a send the wire's index is the choice; without one it only seeds the page's own pick. A sent pick
    // shows until the room's index says it, or for PENDING_FRAMES repaints (a refused pick falls back to what the room holds)
    const sent = (): number | undefined => {
      if (pending !== undefined && (said() === pending.option || ++pending.frames > PENDING_FRAMES)) pending = undefined;
      return pending?.option;
    };
    const current = (): number => (back && ports.send !== undefined ? sent() ?? said() ?? chosen : chosen ?? said()) ?? fallback;
    const line = document.createElement('div'); line.className = 'ws-gmenu-row'; line.dataset['setting'] = row.id;
    const label = document.createElement('span'); label.className = 'ws-gmenu-swlabel'; label.textContent = say(row.label);
    const box = document.createElement('div'); box.className = 'ws-gmenu-seg';
    const buttons: HTMLButtonElement[] = [];
    let painted = -1;
    const paint = (): void => { const on = current(); if (on === painted) return; painted = on; buttons.forEach((button, at) => { button.classList.toggle('active', at === on); }); };
    row.options.forEach((option, at) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ws-gmenu-segbtn';
      button.dataset['v'] = option.id; button.textContent = say(option.label);
      ports.scope.listen(button, 'click', () => {
        chosen = at;
        if (back && ports.send !== undefined) { pending = { option: at, frames: 0 }; ports.send(row.id, at); }
        paint();
      });
      buttons.push(button);
    });
    box.append(...buttons); line.append(label, box); paint();
    // the wire's index may arrive after the menu draws: the row repaints when it changes (and when the pointer comes to it)
    ports.scope.listen(line, 'pointerenter', paint);
    ports.every?.(paint);
    ports.scope.onDispose(ports.put(GROUPS[row.group], [line]));
  }
}
