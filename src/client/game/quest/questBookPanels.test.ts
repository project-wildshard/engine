// @vitest-environment happy-dom
// HOST-AUDIT HA19/HA28: a `quests` panel reads the quest book (collections, chapters) and draws engine icons.
import { expect, test } from 'vitest';
import { declarePanel } from '@wildshard/engine/ui/panel';
import { icon } from '@wildshard/engine/ui/icons';
import { expandPanelTemplates, type IconTemplate } from '../ui/panelTemplates';
import { questBookValues } from './questBookPanels';

const TABLE = {
  quests: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  collections: [{ id: 'shells', title: 'Shells', finds: ['s1', 's2', 's3'], rewards: [{ count: 2 }, { count: 3 }] }],
  chapters: [{ id: 'one', title: 'One', quests: ['a'] }, { id: 'two', title: 'Two', quests: ['b'], after: 'one' }, { id: 'three', title: 'Three', quests: ['c'], after: 'two' }],
};
const read = (flags: readonly string[], done: readonly string[]) => (id: string) => ({ flags: { has: (flag: string): boolean => flags.includes(flag) }, isComplete: done.includes(id) });

test('the book counts finds across the quests, rewards reached and the chapter in play', (): void => {
  const book = questBookValues(TABLE, read(['s1', 's3'], ['a']));
  expect(book.collections).toEqual([{ id: 'shells', title: 'Shells', found: 2, of: 3, full: false,
    finds: [{ id: 's1', found: true }, { id: 's2', found: false }, { id: 's3', found: true }], rewards: [{ count: 2, reached: true }, { count: 3, reached: false }] }]);
  expect(book.chapters.map(row => [row.id, row.done, row.active])).toEqual([['one', true, false], ['two', false, true], ['three', false, false]]);
  // no quest installed yet: nothing found, nothing done, the first chapter in play
  const none = questBookValues(TABLE, () => undefined);
  expect(none.collections[0]?.found).toBe(0);
  expect(none.chapters.map(row => row.active)).toEqual([true, false, false]);
});

test('a template node draws an engine icon as its content, text over it', (): void => {
  const templates: IconTemplate[] = [{ repeat: { source: 'items', as: 'f' }, tag: 'i', cls: 'stick', icon: { lookup: { a: 'pin' }, key: { read: 'f' }, fallback: 'book' } },
    { tag: 'b', text: 'words', icon: 'pin' }];
  const nodes = expandPanelTemplates(templates, { items: ['a', 'z'] }).nodes;
  const [pin, book, words] = nodes.map(node => declarePanel(node).root);
  // as the engine's own renderers write an icon (bag.ts: innerHTML)
  const drawn = (id: Parameters<typeof icon>[0]): string => { const node = document.createElement('i'); node.innerHTML = icon(id); return node.innerHTML; };
  expect(pin?.outerHTML).toBe(`<i class="stick">${drawn('pin')}</i>`);
  expect(book?.innerHTML).toBe(drawn('book'));
  expect(words?.outerHTML).toBe('<b>words</b>');
});
