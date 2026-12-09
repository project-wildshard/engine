// @vitest-environment happy-dom
// HOST-AUDIT HA28: a theme's fonts head the engine's faces for the scope's life.
import { expect, test, vi } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { installThemeFonts } from './declaredFonts';

class FakeFace { readonly family: string; constructor(family: string) { this.family = family; } load(): Promise<this> { return Promise.resolve(this); } }

test('display and body fonts head the page faces and leave with the scope', async () => {
  vi.stubGlobal('FontFace', FakeFace);
  const root = document.createElement('div'), added: unknown[] = [];
  root.style.setProperty('--ws-display', "'Rajdhani', sans-serif");
  const fonts = { add: (face: unknown) => { added.push(face); return fonts as unknown as FontFaceSet; }, delete: (face: unknown) => { added.splice(added.indexOf(face), 1); return true; } };
  const widgets = [{ kind: 'theme', id: 'look', fonts: { display: 'aa', body: 'bb' } }] as unknown as UiWidget[];
  const scope = new Scope('theme');
  await installThemeFonts(widgets, new Map([['aa', new Uint8Array(4)], ['bb', new Uint8Array(4)]]), scope, root, fonts);
  expect(root.style.getPropertyValue('--ws-display')).toMatch(/^'ws-theme-display-\d+', 'Rajdhani', sans-serif$/u);
  expect(root.style.getPropertyValue('--ws-mono')).toMatch(/^'ws-theme-body-\d+'/u);
  expect(added).toHaveLength(2);
  scope.dispose();
  expect(root.style.getPropertyValue('--ws-display')).toBe("'Rajdhani', sans-serif");
  expect(added).toHaveLength(0);
  vi.unstubAllGlobals();
});

test('an older theme ending leaves a newer one in place', async () => {
  vi.stubGlobal('FontFace', FakeFace);
  const root = document.createElement('div'), fonts = { add: () => fonts as unknown as FontFaceSet, delete: () => true };
  const widgets = [{ kind: 'theme', id: 'look', fonts: { display: 'aa' } }] as unknown as UiWidget[], assets = new Map([['aa', new Uint8Array(4)]]);
  const older = new Scope('older'), newer = new Scope('newer');
  await installThemeFonts(widgets, assets, older, root, fonts);
  await installThemeFonts(widgets, assets, newer, root, fonts);
  const newest = root.style.getPropertyValue('--ws-display');
  older.dispose();
  expect(root.style.getPropertyValue('--ws-display')).toBe(newest);
  newer.dispose();
  vi.unstubAllGlobals();
});

test('no assets at hand, or no theme fonts, change nothing', async () => {
  const root = document.createElement('div');
  await installThemeFonts([{ kind: 'theme', id: 'look', fonts: { display: 'aa' } }] as unknown as UiWidget[], null, new Scope('t'), root, null);
  await installThemeFonts([], new Map(), new Scope('t'), root, null);
  expect(root.getAttribute('style')).toBeNull();
});

test('a newer theme wins whatever order the loads finish in, and the last to leave gives the token back', async () => {
  const gates: (() => void)[] = [];
  class SlowFace { readonly family: string; constructor(family: string) { this.family = family; } load(): Promise<this> { return new Promise(resolve => { gates.push(() => { resolve(this); }); }); } }
  vi.stubGlobal('FontFace', SlowFace);
  const root = document.createElement('div'), fonts = { add: () => fonts as unknown as FontFaceSet, delete: () => true };
  root.style.setProperty('--ws-display', "'Rajdhani'", 'important');
  const widgets = [{ kind: 'theme', id: 'look', fonts: { display: 'aa' } }] as unknown as UiWidget[], assets = new Map([['aa', new Uint8Array(4)]]);
  const older = new Scope('older'), newer = new Scope('newer');
  const a = installThemeFonts(widgets, assets, older, root, fonts), b = installThemeFonts(widgets, assets, newer, root, fonts);
  gates[1]?.(); await b; const newest = root.style.getPropertyValue('--ws-display');
  expect(newest).toMatch(/, 'Rajdhani'$/u);
  gates[0]?.(); await a;
  expect(root.style.getPropertyValue('--ws-display')).toBe(newest);
  newer.dispose();
  expect(root.style.getPropertyValue('--ws-display')).not.toBe(newest);
  older.dispose();
  expect([root.style.getPropertyValue('--ws-display'), root.style.getPropertyPriority('--ws-display')]).toEqual(["'Rajdhani'", 'important']);
  vi.unstubAllGlobals();
});
