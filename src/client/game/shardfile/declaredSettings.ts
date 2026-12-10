// HOST-AUDIT HA28 (G25): the shard's `setting` widgets, drawn in the game menu's Settings as a row of option buttons in the
// group the row names. A choice that writes back (an `index` player field, or an option's quest flag) is for the authority's
// `setting` act (`settingWrites.ts`), which checks it against the same rows and writes that player's field and flags; the row
// shows the index the wire carries. Until the live wire codec carries the act, every choice stays this page's own, as a
// setting's `writes` string field does (the wire carries no words yet).
import type { Binding, UiWidget } from '@wildshard/format/uiWidgets';
import type { Scope } from '@wildshard/engine/app/scope';
import type { GameMenu } from '@wildshard/engine/ui/Menu';

type SettingsGroup = Parameters<GameMenu['addSettingsSection']>[0];

type Setting = Extract<UiWidget, { kind: 'setting' }>;
export interface DeclaredSettingsPorts {
  /** add rows to a Settings group (the game menu's `addSettingsSection`); returns its release */
  readonly put: (group: SettingsGroup, els: readonly HTMLElement[]) => () => void;
  readonly scope: Scope;
  /** send a choice that writes back to the authority; absent, the choice stays this page's (the live wire codec,
   *  `@wildshard/wire`, carries no setting arm yet) */
  readonly send?: (id: string, option: number) => void;
  /** a declared field's value (the setting's index, on the wire); undefined: not said yet */
  readonly read: (binding: Extract<Binding, { scope: string }>) => number | string | undefined;
  /** a label's words: a `ui/strings` key's, else the label as written */
  readonly say?: (key: string) => string | undefined;
}

/** Where each setting group sits among the menu's tabs. */
const GROUPS: Readonly<Record<Setting['group'], SettingsGroup>> = { graphics: 'graphics.main', audio: 'sound.volume', controls: 'controls.keys', game: 'system.link' };

const writesBack = (row: Setting): boolean => row.index !== undefined || row.options.some(option => option.flag !== undefined);

/** Draw the setting widgets; the rows a page's Settings shows live as long as `scope`. */
export function installDeclaredSettings(widgets: readonly UiWidget[], ports: DeclaredSettingsPorts): void {
  const settings = widgets.filter((row): row is Setting => row.kind === 'setting');
  const say = (text: string): string => ports.say?.(text) ?? text;
  for (const row of settings) {
    const back = writesBack(row), index = row.index;
    const fallback = Math.max(0, row.options.findIndex(option => option.id === row.default));
    let chosen: number | undefined;
    const said = (): number | undefined => {
      const value = index === undefined ? undefined : ports.read({ state: index.state, scope: 'player' });
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < row.options.length ? value : undefined;
    };
    // Codex HA28 r2: with a send the wire's index is the choice; without one it only seeds the page's own pick
    const current = (): number => (back && ports.send !== undefined ? said() ?? chosen : chosen ?? said()) ?? fallback;
    const line = document.createElement('div'); line.className = 'ws-gmenu-row'; line.dataset['setting'] = row.id;
    const label = document.createElement('span'); label.className = 'ws-gmenu-swlabel'; label.textContent = say(row.label);
    const box = document.createElement('div'); box.className = 'ws-gmenu-seg';
    const buttons: HTMLButtonElement[] = [];
    const paint = (): void => { const on = current(); buttons.forEach((button, at) => { button.classList.toggle('active', at === on); }); };
    row.options.forEach((option, at) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'ws-gmenu-segbtn';
      button.dataset['v'] = option.id; button.textContent = say(option.label);
      ports.scope.listen(button, 'click', () => { chosen = at; if (back) ports.send?.(row.id, at); paint(); });
      buttons.push(button);
    });
    box.append(...buttons); line.append(label, box); paint();
    // the wire's index may arrive after the menu draws: the row repaints whenever the pointer comes to it
    ports.scope.listen(line, 'pointerenter', paint);
    ports.scope.onDispose(ports.put(GROUPS[row.group], [line]));
  }
}
