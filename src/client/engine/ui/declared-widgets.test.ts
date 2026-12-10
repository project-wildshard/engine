// @vitest-environment happy-dom
// HOST-AUDIT HA28 (G25): declared `meter` and `readout` widgets draw in the HUD's bands and follow their show rules.
import { afterEach, expect, test } from 'vitest';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { Scope } from '../../../shared/engine/app/scope';
import type { SystemSpec } from '../app/systems';
import { formatReadout, mapDrawsReadout, mountDeclaredWidgets } from './widgets';
import { engineRead } from './engineReads';

let scope = new Scope('declared-widgets-test');
afterEach(() => { scope.dispose(); scope = new Scope('declared-widgets-test'); document.body.replaceChildren(); });

function mount(widgets: UiWidget[], values: Map<string, number>) {
  const systems: SystemSpec[] = [], placed: { band: string; el: HTMLElement }[] = [];
  const handles = mountDeclaredWidgets(widgets, { hud: { widget: (band, el) => { placed.push({ band, el }); document.body.append(el); } },
    system: spec => { systems.push(spec); }, scope,
    read: binding => ('state' in binding ? values.get(binding.state) : undefined) });
  return { handles, placed, frame: () => { for (const system of systems) system.run(1 / 60, 0); } };
}

test('HA28: a meter draws its value against its max in its slot\'s band, and hides above its `below` share', () => {
  const values = new Map([['oil', 3], ['oil.max', 4]]);
  const { handles, placed, frame } = mount([{ kind: 'meter', id: 'w.oil', label: 'OIL', slot: 'status', value: { state: 'oil', scope: 'player' },
    max: { state: 'oil.max', scope: 'player' }, below: 0.5 }], values);
  expect(placed.map(p => p.band)).toEqual(['band.2']);
  const row = handles.drawn.get('w.oil');
  expect(row?.textContent).toContain('OIL'); expect(row?.querySelector<HTMLElement>('i')?.style.width).toBe('75%');
  expect(row?.hidden).toBe(true); // 75 % stands above the 50 % `below`
  values.set('oil', 1); frame();
  expect(row?.hidden).toBe(false); expect(row?.querySelector<HTMLElement>('i')?.style.width).toBe('25%');
});

test('HA28: a readout formats its value, waits for a value, and a `when` bool gates it', () => {
  const values = new Map([['lap', 75]]);
  const { handles, frame } = mount([
    { kind: 'readout', id: 'w.lap', slot: 'tracker', value: { state: 'lap', scope: 'player' }, format: 'time', when: { state: 'racing', scope: 'player' } },
    { kind: 'readout', id: 'w.day', slot: 'status', value: { read: 'clock.hour' }, format: 'clock' },
  ], values);
  const lap = handles.drawn.get('w.lap'), day = handles.drawn.get('w.day');
  expect(lap?.textContent).toBe('1:15'); expect(lap?.hidden).toBe(true);
  values.set('racing', 1); frame(); expect(lap?.hidden).toBe(false);
  expect(day?.hidden).toBe(true); // an engine read this page does not serve yet
});

test('HA28: a chip shows its title, figure and sub-line in the tracker band while its bool holds', () => {
  const values = new Map([['wave', 3], ['left', 12]]);
  const { handles, placed, frame } = mount([{ kind: 'chip', id: 'w.wave', title: 'WAVE', figure: { state: 'wave', scope: 'shared' },
    sub: { state: 'left', scope: 'shared' }, when: { state: 'defending', scope: 'shared' }, tone: 'warn' }], values);
  expect(placed.map(p => p.band)).toEqual(['band.4']);
  const chip = handles.drawn.get('w.wave');
  expect(chip?.hidden).toBe(true); expect(chip?.dataset['tone']).toBe('warn');
  values.set('defending', 1); frame();
  expect(chip?.hidden).toBe(false); expect(chip?.textContent).toBe('WAVE312');
});

test('HA28: a badge draws the level and the XP against the next mark, and waits for a level', () => {
  const values = new Map([['xp', 30], ['next', 120]]);
  const { handles, placed, frame } = mount([{ kind: 'badge', id: 'w.lv', slot: 'xp', level: { state: 'lv', scope: 'player' },
    xp: { state: 'xp', scope: 'player' }, next: { state: 'next', scope: 'player' } }], values);
  expect(placed.map(p => p.band)).toEqual(['band.1']);
  const badge = handles.drawn.get('w.lv');
  expect(badge?.hidden).toBe(true); // no level yet
  values.set('lv', 4); frame();
  expect(badge?.hidden).toBe(false); expect(badge?.textContent).toBe('LV 430 / 120');
  expect(badge?.querySelector<HTMLElement>('i')?.style.width).toBe('25%');
});

test('HA28: the kinds this engine does not draw yet are listed, the look rows are not', () => {
  const { handles } = mount([
    { kind: 'plate', id: 'w.plate', rank: 'elite', level: true, con: true, range: 30, status: false },
    { kind: 'icons', id: 'kit', image: 'a'.repeat(64), size: 32, cells: { a: [0, 0] } },
    { kind: 'meter', id: 'w.boss', label: 'X', slot: 'boss', value: { read: 'boss.health' }, max: 1 },
  ], new Map());
  expect(handles.waiting).toEqual(['w.plate', 'w.boss']);
  expect(handles.drawn.size).toBe(0);
});

test('HA28: readout formats', () => {
  expect(formatReadout('percent', 0.42)).toBe('42%');
  expect(formatReadout('time', 3599.9)).toBe('59:59');
  expect(formatReadout('clock', 13.5)).toBe('13:30');
  expect(formatReadout('number', 2.345)).toBe('2.35');
  expect(formatReadout('text', 'North Gate')).toBe('North Gate');
  expect(formatReadout('number', undefined)).toBe('');
});

test('HA28: a banner says its ui/strings words at its moment, keeps quiet without them, and draws no row', () => {
  const said: string[] = [];
  const tell: { on?: (moment: 'boss' | 'quest-complete' | 'area') => void } = {};
  const handles = mountDeclaredWidgets([
    { kind: 'banner', id: 'w.won', moment: 'quest-complete', text: 'banner.won' },
    { kind: 'banner', id: 'w.boss', moment: 'boss', text: 'banner.missing' },
  ], { hud: { widget: () => { throw new Error('A banner takes no band'); } }, system: () => undefined, scope, read: () => undefined,
    moments: on => { tell.on = on; }, say: key => (key === 'banner.won' ? 'Quest done' : undefined), banner: text => { said.push(text); } });
  expect(handles.waiting).toEqual([]);
  tell.on?.('quest-complete'); tell.on?.('boss'); tell.on?.('area');
  expect(said).toEqual(['Quest done']);
});

test('HA28: a purse shows the shard\'s currency a moment after its balance moves; one this page holds none of stays hidden', () => {
  const systems: SystemSpec[] = [], placed: string[] = [];
  let coins = 5;
  const handles = mountDeclaredWidgets([{ kind: 'purse', id: 'w.purse', currencies: ['shell', 'gem'] }], {
    hud: { widget: (band, el) => { placed.push(band); document.body.append(el); } }, system: spec => { systems.push(spec); }, scope, read: () => undefined,
    currency: id => (id === 'shell' ? { name: 'Shells', count: coins } : undefined) });
  const frame = (dt: number): void => { for (const system of systems) system.run(dt, 0); };
  const shell = handles.drawn.get('w.purse:shell'), gem = handles.drawn.get('w.purse:gem');
  expect(placed).toEqual(['band.2', 'band.2']);
  expect(shell?.textContent).toBe('Shells5'); expect(shell?.hidden).toBe(true); expect(gem?.hidden).toBe(true);
  coins = 12; frame(0.1); expect(shell?.textContent).toBe('Shells12'); expect(shell?.hidden).toBe(false);
  frame(4); expect(shell?.hidden).toBe(true);
});

test('HA28: a theme puts its palette and frame on the page for its scope, and leaves the engine\'s on dispose', () => {
  const own = new Scope('theme-test'), root = document.documentElement;
  const handles = mountDeclaredWidgets([{ kind: 'theme', id: 'look', palette: { accent: '#ff8800', bad: '#aa0000' }, frame: 'paper' }],
    { hud: { widget: () => undefined }, system: () => undefined, scope: own, read: () => undefined });
  expect(handles.waiting).toEqual([]);
  expect(root.style.getPropertyValue('--ws-cyan')).toBe('#ff8800');
  expect(root.style.getPropertyValue('--ws-cyan-line')).toBe('rgba(255, 136, 0, 0.35)');
  expect(root.style.getPropertyValue('--ws-red')).toBe('#aa0000'); expect(root.dataset['wsFrame']).toBe('paper');
  own.dispose();
  expect(root.style.getPropertyValue('--ws-cyan')).toBe(''); expect(root.dataset['wsFrame']).toBeUndefined();
});

test('HA28: a slotbar shows each declared slot, and the item in hand on the slot it equips to', () => {
  const systems: SystemSpec[] = [];
  let held: string | null = null;
  const handles = mountDeclaredWidgets([{ kind: 'slotbar', id: 'w.bar', slots: ['main', 'saddle', 'gone'] }], {
    hud: { widget: (_band, el) => { document.body.append(el); } }, system: spec => { systems.push(spec); }, scope, read: () => undefined,
    slot: id => (id === 'main' ? { label: 'Hand', held } : id === 'saddle' ? { label: 'Saddle', held: null } : undefined) });
  const frame = (): void => { for (const system of systems) system.run(1 / 60, 0); };
  const main = handles.drawn.get('w.bar:main'), saddle = handles.drawn.get('w.bar:saddle'), gone = handles.drawn.get('w.bar:gone');
  expect([main?.textContent, main?.hidden, saddle?.textContent, gone?.hidden]).toEqual(['Hand', false, 'Saddle', true]);
  held = 'Whip'; frame();
  expect(main?.textContent).toBe('HandWhip'); expect(main?.dataset['active']).toBe('true');
});

test('HA28: the map layers name the band the feet stand in as the place.layer read', () => {
  let y = -4;
  const own = new Scope('layers-test');
  const handles = mountDeclaredWidgets([
    { kind: 'mapLayer', id: 'deck', label: 'Upper deck', from: 5, to: 20, fog: false, order: 1 },
    { kind: 'mapLayer', id: 'hold', label: 'Hold', from: -10, to: 5, fog: true, order: 0 },
  ], { hud: { widget: () => undefined }, system: () => undefined, scope: own, read: () => undefined, height: () => y });
  expect(handles.waiting).toEqual([]);
  expect(engineRead('place.layer')).toBe('Hold');
  y = 7; expect(engineRead('place.layer')).toBe('Upper deck');
  y = 40; expect(engineRead('place.layer')).toBeUndefined();
  own.dispose(); y = 7; expect(engineRead('place.layer')).toBeUndefined();
});

test('HA28: a normal-rank plate sets the head bars\' range and is not waiting; an elite one still waits', () => {
  const handles = mountDeclaredWidgets([
    { kind: 'plate', id: 'w.near', rank: 'normal', level: false, con: false, range: 25, status: false },
    { kind: 'plate', id: 'w.elite', rank: 'elite', level: true, con: true, range: 40, status: true },
  ], { hud: { widget: () => undefined }, system: () => undefined, scope, read: () => undefined });
  expect(handles.waiting).toEqual(['w.elite']);
});

test('HA28: a clock readout in the mini slot is the map\'s day badge: no HUD band, not waiting', () => {
  const day: UiWidget = { kind: 'readout', id: 'hud.day', slot: 'mini', value: { read: 'clock.phase' }, format: 'clock' };
  expect(mapDrawsReadout(day)).toBe(true);
  expect(mapDrawsReadout({ ...day, slot: 'status' }), 'a status clock is text in its band').toBe(false);
  expect(mapDrawsReadout({ ...day, format: 'time' }), 'a timer in the mini slot is not the badge').toBe(false);
  const { handles, placed } = mount([day], new Map());
  expect(placed).toEqual([]);
  expect(handles.waiting).toEqual([]);
});
