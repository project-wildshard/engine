// @vitest-environment happy-dom
// HOST-AUDIT HA28 (G25): a declared marker says what it marks and when it shows; a boss panel where its bar marks phases.
import { afterEach, expect, test } from 'vitest';
import { Scope } from '../../../shared/engine/app/scope';
import type { SystemSpec } from '../app/systems';
import { mountDeclaredHud, type DeclaredHud } from './declared';

let scope = new Scope('declared-marker-test');
afterEach(() => { scope.dispose(); scope = new Scope('declared-marker-test'); document.body.replaceChildren(); });

test('HA28: a marker carries its mark and shows only while its declared bool holds', () => {
  const values = new Map([['quest.open', 0]]), systems: SystemSpec[] = [];
  const rows: DeclaredHud[] = [
    { kind: 'marker', id: 'm.giver', label: 'Ferryman', at: [0, 1, 0], mark: 'giver', when: { state: 'quest.open', scope: 'player' } },
    { kind: 'marker', id: 'm.plain', label: 'Dock', at: [1, 1, 0] },
  ];
  const handles = mountDeclaredHud(rows, { hud: { pin: () => undefined, widget: () => undefined, relabel: () => () => undefined },
    system: spec => { systems.push(spec); }, scope, read: field => values.get(field) ?? 0 });
  const giver = handles.markers.get('m.giver'), plain = handles.markers.get('m.plain');
  expect(giver?.dataset['mark']).toBe('giver'); expect(giver?.classList.contains('ws-mark-giver')).toBe(true);
  expect(giver?.hidden).toBe(true); expect(plain?.hidden).toBe(false); expect(plain?.dataset['mark']).toBeUndefined();
  values.set('quest.open', 1);
  for (const system of systems) system.run(1 / 60, 0);
  expect(giver?.hidden).toBe(false);
});

test('HA28: a boss panel hands its phase marks to the bar that drives it', () => {
  const rows: DeclaredHud[] = [
    { kind: 'bossPanel', id: 'b.one', encounter: 'enc.one', name: 'One', title: 'The First', retry: 'Again', phases: [0.66, 0.33] },
    { kind: 'bossPanel', id: 'b.two', encounter: 'enc.two', name: 'Two', title: 'The Second', retry: 'Again' },
  ];
  const handles = mountDeclaredHud(rows, { hud: { pin: () => undefined, widget: () => undefined, relabel: () => () => undefined },
    system: () => undefined, scope, read: () => 0, bossRoot: document.body });
  expect(handles.bosses.get('enc.one')?.marks).toEqual([0.66, 0.33]);
  expect(handles.bosses.get('enc.two')?.marks).toBeUndefined();
});
