import type { Player } from '../player/Player';
import type { EquipmentService } from '../combat/EquipmentService';
import type { Scope } from '../../../shared/engine/app/scope';
import { app } from '../app/runtime';
import type { InputContextDef } from '../../../server/engine/level/context';
import type { WeaponUi } from '../../../shared/engine/combat/Equipment';
import type { Action, TouchVerb } from './InputService';
import { inWorld, installLeaveGuard } from '../ui/leaveGuard';

/** The level installs one device listener set; mode contexts compose with plugin verbs. */
export function installGameplayInput(player: Player, canvas: HTMLCanvasElement, scope: Scope, contexts: readonly InputContextDef[]): void {
  const input = app.input;
  player.inputService = input;
  input.captureAim = () => player.sampleAimCommand();
  scope.onDispose(() => { input.captureAim = null; });
  input.install(scope, canvas, (x, y) => { player.look(x, y); });
  installLeaveGuard(scope); // KP4: ⌘W / ⌘Q / Ctrl+W in the world asks before the tab goes
  input.playing = inWorld; scope.onDispose(() => { input.playing = () => false; }); // KP3: the game's keys, only in the world
  for (const def of contexts) input.register(def, scope);
  input.push('onFoot', scope);
  app.ui.connectInput(input, app.engineScope);
  scope.listen(document, 'pointerlockchange', () => { player.locked = document.pointerLockElement === canvas; });
  const mode = (id: string, on: boolean): void => { if (on) input.push(id, scope); else input.pop(id); };
  app.addSystem({ id: 'engine.input.contexts', phase: 'input', before: ['engine.input.collect', 'engine.player.input'], run: () => {
    mode('swim', player.swimming); mode('board', player.hover);
    mode('explore', app.state === 'explore');
    input.refresh(); input.repaint();
  } }, scope);
  app.addSystem({ id: 'engine.input.edges', phase: 'late', run: () => { input.endFrame(); } }, scope);
}
/** The touch layout's own buttons: a held row's verb for one of these re-dresses its disc, never a verb slot. */
const DISC_ACTIONS: ReadonlySet<string> = new Set(['attack', 'aim', 'heavy', 'lock', 'reload', 'jump', 'dodge']);
/** HOST-AUDIT HA14: the verb slots a held row's own `verbs` fill: the ones past the layout's discs, first two, in order. */
export function heldVerbSlots(verbs: WeaponUi['verbs']): Partial<Record<'verb.1' | 'verb.2', TouchVerb>> {
  const extra = (verbs ?? []).filter(verb => !DISC_ACTIONS.has(verb.action)).slice(0, 2), slots: Partial<Record<'verb.1' | 'verb.2', TouchVerb>> = {};
  extra.forEach((verb, index) => { slots[index === 0 ? 'verb.1' : 'verb.2'] = { action: verb.action as Action, label: verb.label ?? verb.action, icon: verb.icon ?? '',
    ...(verb.press === 'hold' || verb.press === 'charge' ? { hold: true } : {}) }; });
  return slots;
}
/**
 * HOST-AUDIT HA28: a movement mode's own touch verbs (`ui/ui` `verbs` rows): while `mode()` names a row's mode, its verbs
 * ride in the verb slots as a held row's do, above the held row's (a mode's verbs are what the thumb needs then).
 */
export function modeVerbsContext(rows: readonly { readonly mode: string; readonly verbs: NonNullable<WeaponUi['verbs']> }[], mode: () => string, scope: Scope): void {
  const input = app.input, slotted = new Map(rows.flatMap(row => {
    const slots = heldVerbSlots(row.verbs);
    return Object.keys(slots).length === 0 ? [] : [[row.mode, { id: `mode.verbs.${row.mode}`, slots }] as const];
  }));
  if (slotted.size === 0) return;
  for (const { id, slots } of slotted.values()) input.register({ id, actions: Object.values(slots).map(verb => verb.action), touch: { relabel: {}, verbs: slots } }, scope);
  let pushed = '';
  app.addSystem({ id: 'engine.input.mode-verbs', phase: 'input', before: ['engine.input.contexts'], after: ['engine.input.weapon'], run: () => {
    const id = slotted.get(mode())?.id ?? '';
    if (id === pushed) return;
    if (pushed !== '') input.pop(pushed);
    if (id !== '') input.push(id, scope);
    pushed = id;
  } }, scope);
}
export function weaponInputContext(equipment: EquipmentService, scope: Scope): void {
  const input = app.input;
  let current = '', verbs = '';
  const registered = new Set<string>();
  app.addSystem({ id: 'engine.input.weapon', phase: 'input', before: ['engine.input.contexts'], run: () => {
    const row = equipment.current.row, next = row.ui.inputContext ?? '';
    if (next !== current) { if (current !== '') input.pop(current); if (next !== '') input.push(next, scope); current = next; }
    // a held row's own verbs ride above its context, in the verb slots (HA14); a row that names none adds nothing
    const slots = heldVerbSlots(row.ui.verbs), id = Object.keys(slots).length === 0 ? '' : `held.verbs.${row.id}`;
    if (id !== verbs) {
      if (verbs !== '') input.pop(verbs);
      if (id !== '') {
        if (!registered.has(id)) { registered.add(id); input.register({ id, actions: Object.values(slots).map(verb => verb.action), touch: { relabel: {}, verbs: slots } }, scope); }
        input.push(id, scope);
      }
      verbs = id;
    }
  } }, scope);
}
