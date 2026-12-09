import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { icon } from '@wildshard/engine/ui/icons';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { hashedAtlas, installDeclaredIcons, undeclaredAtlasIcons } from './declaredIcons';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32"><rect x="0" y="0" width="32" height="32" fill="#c08040"/><circle cx="48" cy="16" r="12" fill="#4080c0"/></svg>';
const inline = (id: string): UiWidget => ({ kind: 'icons', id, image: `data:image/svg+xml,${encodeURIComponent(svg)}`, size: 32, cells: { crate: [0, 0], orb: [1, 0] } });
const hashed = 'a'.repeat(64);

test('HA28: an atlas cell draws its cell of the atlas image for the scope\'s life', () => {
  const scope = new Scope('icons');
  expect(installDeclaredIcons([inline('props')], null, scope)).toEqual(['props']);
  const orb = icon('props:orb');
  expect(orb).toContain('viewBox="32 0 32 32"');
  expect(orb).toContain('<image href="data:image/svg+xml,');
  expect(orb).not.toContain('"<');
  expect(icon('props:none')).toBe(icon('nothing:here')); // an unknown cell or atlas draws the empty box
  scope.dispose();
  expect(icon('props:orb')).toBe(icon('nothing:here'));
  expect(icon('lock')).toContain('<rect'); // the engine's glyphs stay as they were
});

test('HA28: a hashed atlas image reads the admitted asset, and waits where no assets are at hand', () => {
  const scope = new Scope('icons-hashed'), row: UiWidget = { ...inline('kit'), image: hashed } as UiWidget;
  expect(installDeclaredIcons([row], null, scope)).toEqual([]);
  expect(installDeclaredIcons([row], new Map([[hashed, new TextEncoder().encode(svg)]]), scope)).toEqual(['kit']);
  expect(icon('kit:crate')).toContain('viewBox="0 0 32 32"');
  expect(() => installDeclaredIcons([{ ...inline('bad'), image: 'b'.repeat(64) } as UiWidget], new Map(), scope)).toThrow(/admitted image/u);
  const active = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><script/></svg>');
  expect(() => installDeclaredIcons([{ ...inline('evil'), image: 'c'.repeat(64) } as UiWidget], new Map([['c'.repeat(64), active]]), scope)).toThrow();
  scope.dispose();
});

test('HA28: a grid cell keeps its assets for its HUD only when an atlas image is hashed', () => {
  expect(hashedAtlas({ widgets: [inline('props')] })).toBe(false);
  expect(hashedAtlas({ widgets: [{ ...inline('kit'), image: hashed } as UiWidget] })).toBe(true);
  expect(hashedAtlas({})).toBe(false);
});

test('HA28: a blob\'s atlas icons are looked up against the ui/ui icons rows; fixed glyphs pass', () => {
  const widgets = [{ kind: 'icons', id: 'kit', image: 'data:image/svg+xml,<svg/>', size: 32, cells: { shell: [0, 0], net: [1, 0] } }] as unknown as readonly UiWidget[];
  expect(undeclaredAtlasIcons(['kit:shell', 'star', 'kit:net'], widgets)).toEqual([]);
  expect(undeclaredAtlasIcons(['kit:crab', 'gone:shell', 'kit:crab', 'kit:toString'], widgets)).toEqual(['kit:crab', 'gone:shell', 'kit:toString']);
});
