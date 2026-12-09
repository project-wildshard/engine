import { registerIconAtlas } from '@wildshard/engine/ui/icons';
import type { Scope } from '@wildshard/engine/app/scope';
import { parseSketchSvg } from '@wildshard/format/sketch';
import type { UiWidget } from '@wildshard/format/uiWidgets';

const SVG_DATA = 'data:image/svg+xml,';

/**
 * HOST-AUDIT HA28 (S81): a shard's icon atlases (`ui/ui` `icons` widget rows), installed for the scope's life, so any
 * icon field may name a cell as `<atlas>:<cell>`. An atlas image is inert SVG data or an admitted hash of one; the image
 * is parsed through the format's sketch parser, so nothing active reaches the page. A page with no admitted assets at
 * hand (`assets` null) installs only the atlases whose image is inline data; a hashed one's cells draw as empty glyphs
 * there. A grid data cell's stay hands its copy's assets in when it declares a hashed atlas (`hashedAtlas`). Returns the
 * atlas ids installed.
 */
export const hashedAtlas = (source: { readonly widgets?: readonly UiWidget[] }): boolean =>
  (source.widgets ?? []).some(row => row.kind === 'icons' && !row.image.startsWith(SVG_DATA));
export function installDeclaredIcons(widgets: readonly UiWidget[], assets: ReadonlyMap<string, Uint8Array> | null, scope: Scope): string[] {
  const installed: string[] = [];
  for (const row of widgets) {
    if (row.kind !== 'icons') continue;
    let xml: string;
    if (row.image.startsWith(SVG_DATA)) xml = decodeURIComponent(row.image.slice(SVG_DATA.length));
    else if (assets === null) continue;
    else {
      const bytes = assets.get(row.image);
      if (bytes === undefined) throw new Error(`Icon atlas ${row.id} requires its admitted image`);
      xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    }
    const sketch = parseSketchSvg(xml);
    scope.onDispose(registerIconAtlas(row.id, { image: sketch.data, width: sketch.width, height: sketch.height, size: row.size, cells: row.cells }));
    installed.push(row.id);
  }
  return installed;
}
