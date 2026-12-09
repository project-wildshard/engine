import type { Theme, UiWidget } from '@wildshard/format/uiWidgets';
import type { Scope } from '@wildshard/engine/app/scope';

/**
 * HOST-AUDIT HA28: a `theme` row's fonts on the page for the scope's life. Each is an admitted font asset (its hash):
 * `display` heads the engine's display face (`--ws-display`, its own faces after it as fallbacks), `body` heads the
 * page root's face. A page with no admitted assets at hand (a grid stay without them) or a font that fails to load
 * keeps the engine's faces. Resolves once both have loaded or failed.
 */
export async function installThemeFonts(widgets: readonly UiWidget[], assets: ReadonlyMap<string, Uint8Array> | null, scope: Scope,
  root: HTMLElement = document.documentElement, fonts: Pick<FontFaceSet, 'add' | 'delete'> | null = 'fonts' in document ? document.fonts : null): Promise<void> {
  const theme = widgets.find((row): row is Theme => row.kind === 'theme');
  if (theme?.fonts === undefined || assets === null || fonts === null) return;
  const parts = [['display', '--ws-display'], ['body', 'font-family']] as const;
  await Promise.all(parts.map(async ([part, property]) => {
    const hash = theme.fonts?.[part];
    const bytes = hash === undefined ? undefined : assets.get(hash);
    if (bytes === undefined) return;
    const family = `ws-theme-${part}`, face = new FontFace(family, bytes.slice().buffer);
    try { await face.load(); } catch { return; }
    if (scope.disposed || scope.disposing) return;
    fonts.add(face);
    const before = root.style.getPropertyValue(property), fallback = before === '' ? getComputedStyle(root).getPropertyValue(property) : before;
    root.style.setProperty(property, fallback.trim() === '' ? `'${family}'` : `'${family}', ${fallback}`);
    scope.onDispose(() => {
      fonts.delete(face);
      if (before === '') root.style.removeProperty(property); else root.style.setProperty(property, before);
    });
  }));
}
