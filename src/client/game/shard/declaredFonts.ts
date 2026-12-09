import type { Theme, UiWidget } from '@wildshard/format/uiWidgets';
import type { Scope } from '@wildshard/engine/app/scope';

/** Which install holds each root's font tokens now, so an older theme's teardown never undoes a newer one's. */
const holders = new WeakMap<HTMLElement, Map<string, symbol>>();
let serial = 0;

/**
 * HOST-AUDIT HA28: a `theme` row's fonts on the page for the scope's life. Each is an admitted font asset (its hash):
 * `display` heads the engine's display face (`--ws-display`), `body` heads the HUD's text face (`--ws-mono`), the
 * engine's faces after it as fallbacks. A page with no admitted assets at hand (a grid stay without them) or a font
 * that fails to load keeps the engine's faces. Each install's family is its own, so two overlapping themes never pick
 * each other's face. Resolves once both have loaded or failed.
 */
export async function installThemeFonts(widgets: readonly UiWidget[], assets: ReadonlyMap<string, Uint8Array> | null, scope: Scope,
  root: HTMLElement = document.documentElement, fonts: Pick<FontFaceSet, 'add' | 'delete'> | null = 'fonts' in document ? document.fonts : null): Promise<void> {
  const theme = widgets.find((row): row is Theme => row.kind === 'theme');
  if (theme?.fonts === undefined || assets === null || fonts === null) return;
  const parts = [['display', '--ws-display'], ['body', '--ws-mono']] as const;
  await Promise.all(parts.map(async ([part, token]) => {
    const hash = theme.fonts?.[part];
    const bytes = hash === undefined ? undefined : assets.get(hash);
    if (bytes === undefined) return;
    serial += 1;
    const family = `ws-theme-${part}-${String(serial)}`;
    let face: FontFace;
    try { face = new FontFace(family, bytes.slice().buffer); await face.load(); } catch { return; }
    if (scope.disposed || scope.disposing) return;
    fonts.add(face);
    const before = root.style.getPropertyValue(token), priority = root.style.getPropertyPriority(token);
    const computed = getComputedStyle(root).getPropertyValue(token).trim(), fallback = computed === '' ? before.trim() : computed;
    root.style.setProperty(token, fallback === '' ? `'${family}'` : `'${family}', ${fallback}`, priority);
    const mine = Symbol(family);
    let held = holders.get(root);
    if (held === undefined) { held = new Map(); holders.set(root, held); }
    held.set(token, mine);
    scope.onDispose(() => {
      fonts.delete(face);
      if (held.get(token) !== mine) return;
      held.delete(token);
      if (before === '') root.style.removeProperty(token); else root.style.setProperty(token, before, priority);
    });
  }));
}
