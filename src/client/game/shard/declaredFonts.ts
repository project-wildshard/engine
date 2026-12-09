import type { Theme, UiWidget } from '@wildshard/format/uiWidgets';
import type { Scope } from '@wildshard/engine/app/scope';

/** HOST-AUDIT HA28: whether a source's theme declares fonts (admitted font assets a grid stay hands its HUD). */
export const themeFonts = (source: { readonly widgets?: readonly UiWidget[] }): boolean =>
  (source.widgets ?? []).some(row => row.kind === 'theme' && row.fonts !== undefined);

/** One font token on one root: its own value before any theme, and every live install in the order they began. */
interface TokenState {
  readonly before: string;
  readonly priority: string;
  /** the token's face list before any theme wrote it (inline or from the stylesheet): every theme's fallbacks */
  readonly fallback: string;
  readonly installs: { readonly serial: number; family: string | undefined }[];
}
const tokens = new WeakMap<HTMLElement, Map<string, TokenState>>();
let serial = 0;

/** Paint a token from its newest live install that has loaded, or give it back its own value when none has. */
function paint(root: HTMLElement, token: string, state: TokenState): void {
  const family = [...state.installs].reverse().find(install => install.family !== undefined)?.family;
  if (family === undefined) {
    if (state.before === '') root.style.removeProperty(token); else root.style.setProperty(token, state.before, state.priority);
    return;
  }
  root.style.setProperty(token, state.fallback === '' ? `'${family}'` : `'${family}', ${state.fallback}`, state.priority);
}

/**
 * HOST-AUDIT HA28: a `theme` row's fonts on the page for the scope's life. Each is an admitted font asset (its hash):
 * `display` heads the engine's display face (`--ws-display`), `body` heads the HUD's text face (`--ws-mono`), the
 * engine's faces after it as fallbacks. A page with no admitted assets at hand (a grid stay without them) or a font
 * that fails to load keeps the engine's faces. Each install's family is its own; the newest live install that has
 * loaded wins, whatever order loads finish or scopes end in, and the last to leave gives the token back. Resolves once
 * both have loaded or failed.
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
    let byToken = tokens.get(root);
    if (byToken === undefined) { byToken = new Map(); tokens.set(root, byToken); }
    let state = byToken.get(token);
    if (state === undefined) {
      const before = root.style.getPropertyValue(token);
      state = { before, priority: root.style.getPropertyPriority(token), installs: [],
        fallback: before === '' ? getComputedStyle(root).getPropertyValue(token).trim() : before.trim() };
      byToken.set(token, state);
    }
    const install: TokenState['installs'][number] = { serial, family: undefined }, held = state, map = byToken;
    held.installs.push(install);
    let face: FontFace | undefined;
    scope.onDispose(() => {
      if (face !== undefined) fonts.delete(face);
      held.installs.splice(held.installs.indexOf(install), 1);
      paint(root, token, held);
      if (held.installs.length === 0) map.delete(token);
    });
    const family = `ws-theme-${part}-${String(serial)}`;
    try { const loading = new FontFace(family, bytes.slice().buffer); await loading.load(); face = loading; } catch { return; }
    if (scope.disposed || scope.disposing) return;
    fonts.add(face);
    install.family = family;
    paint(root, token, held);
  }));
}
