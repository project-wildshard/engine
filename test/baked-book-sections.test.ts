import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { bakedBookSection, displaysSection } from '../src/client/game/shardfile/bookSections';

// HOST-AUDIT HA11 (G6, lane dw-books): a product's baked geometry book and its displays are read under the generic
// sections `models/baked-blocks` and `models/displays` when it carries them, else under the one-zone names they replace.
const product = (sections: Record<string, unknown>): Parameters<typeof bakedBookSection>[0] => ({
  has: (name: string) => Object.hasOwn(sections, name),
  section: (name: string) => { if (!Object.hasOwn(sections, name)) throw new Error(`missing ${name}`); return sections[name]; },
}) as unknown as Parameters<typeof bakedBookSection>[0];

test('the book and displays are read under their generic sections only (HA11 delete)', () => {
  const book = { id: 'b' }, shelf = { models: {} };
  expect(bakedBookSection(product({ 'models/baked-blocks': book }))).toBe(book);
  expect(displaysSection(product({ 'models/displays': shelf }))).toBe(shelf);
  expect(() => bakedBookSection(product({ 'models/island-library': book }))).toThrow('missing models/baked-blocks');
  expect(() => displaysSection(product({ 'collections/displays': shelf }))).toThrow('missing models/displays');
});

test('no reader names the one-zone sections but the book module', () => {
  for (const file of ['models/islandLibrary.ts', 'models/collectionDisplay.ts', 'shardfile/islandBook.ts', 'shardfile/worldAssemblyPreflight.ts']) {
    const source = readFileSync(new URL(`../src/client/game/${file}`, import.meta.url), 'utf8');
    expect(source, file).not.toMatch(/section\('(models\/island-library|collections\/displays)'\)/u);
  }
});
