// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { Scope } from '@wildshard/engine/app/scope';
import { installDeclaredSettings } from './declaredSettings';

// HOST-AUDIT HA28: a setting row's choice goes to the room (the `setting` act); the row shows the fresh pick until the room's
// index says it, then the room's index, repainted as it arrives. A page lent no send keeps its own pick.
const WIDGETS = [{ kind: 'setting', id: 'pace', label: 'Pace', group: 'game', default: 'calm', writes: { state: 'pace', scope: 'player' },
  index: { state: 'pace_at', scope: 'player' }, options: [{ id: 'calm', label: 'Calm' }, { id: 'brisk', label: 'Brisk' }, { id: 'wild', label: 'Wild' }] }] as unknown as readonly UiWidget[];

function install(send: boolean) {
  const scope = new Scope('declared-settings-test'), rows: HTMLElement[] = [], sent: [string, number][] = [], repaints: (() => void)[] = [];
  let index: number | undefined = 0;
  installDeclaredSettings(WIDGETS, { scope, put: (_group, els) => { rows.push(...els); return () => undefined; }, read: () => index,
    ...(send ? { send: (id: string, option: number) => { sent.push([id, option]); } } : {}), every: repaint => { repaints.push(repaint); } });
  const active = (): string | undefined => rows[0]?.querySelector('.active')?.textContent ?? undefined;
  const click = (at: number): void => { rows[0]?.querySelectorAll('button')[at]?.click(); };
  return { scope, sent, active, click, tick: () => { for (const run of repaints) run(); }, room: (value: number | undefined) => { index = value; } };
}

test('a choice is sent, shows until the room says it, and the room\'s index repaints as it arrives', () => {
  const page = install(true);
  expect(page.active()).toBe('Calm');
  page.click(2);
  expect(page.sent).toEqual([['pace', 2]]);
  page.tick();
  expect(page.active(), 'the fresh pick shows before the room answers').toBe('Wild');
  page.room(2); page.tick();
  expect(page.active()).toBe('Wild');
  // another of this player's seats changed it: the room's index repaints the row with no pointer near it
  page.room(1); page.tick();
  expect(page.active()).toBe('Brisk');
  page.scope.dispose();
});

test('a page lent no send keeps its own pick', () => {
  const page = install(false);
  page.click(1); page.tick();
  expect(page.sent).toEqual([]);
  expect(page.active()).toBe('Brisk');
  page.scope.dispose();
});
