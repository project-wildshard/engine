// QA 12-01 row 2 (t24's zone reviews, at Jake's request): Driftwood, Pine Hollow, Nalati and Nine Dragon froze at spawn under their
// own `wildshard dev`. The dev page is a one-cell world (sharddev `clientPage`, CP11 J522), the zone alone at (0, 0) on frame 1, but
// the dev server kept the zone's catalogue frame (Driftwood 3), so the page refused the welcome. The dev server installs the page's
// one-cell world: every live slug, by the pins' own catalogue, opens on frame 1 under its own name.
import { afterEach, expect, test } from 'vitest';
import { catalogueDocument } from '../src/shared/game/grid/catalogueDocument';
import { cellFrame, installAuthorWorld, worldCells } from '../src/server/host/dedicated/gridCells';

const SLOT = Symbol.for('game.catalogue');
afterEach(() => { Reflect.deleteProperty(globalThis, SLOT); });

test('row 2: every catalogue zone opens a dev world on frame 1, as its one-cell page numbers it', () => {
  const zones = catalogueDocument().grid.cells.map(cell => cell.slug);
  expect(zones.length).toBeGreaterThan(1);
  expect(zones.some(slug => cellFrame(catalogueDocument().grid.cells.find(cell => cell.slug === slug)?.instance ?? slug) !== 1)).toBe(true);
  for (const slug of zones) {
    installAuthorWorld(slug);
    const cells = worldCells(slug, [slug]);
    expect(cells).toEqual([slug]);
    expect(cellFrame(slug)).toBe(1);
    Reflect.deleteProperty(globalThis, SLOT);
  }
});
