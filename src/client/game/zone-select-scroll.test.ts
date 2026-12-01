// @vitest-environment happy-dom
// oxlint-disable-next-line import/no-nodejs-modules -- the real stylesheet, not a copy of it
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { installShards } from './shard/list';
import { buildTitleDeck, type TitleCard } from './titleDeck';

/** QA 12-01 row 3 (t24's zone review, at Jake's request): staging's Zone Select showed Pine Hollow's hero and "Loads Pine Hollow"
 *  under the name NALATI GRASSLANDS, Nalati's under MOSSGATE HOLLOW and Nine Dragon's under SIGNAL DUNES: card 2i under card i. The
 *  deck pages by its track's transform, and a focus or scrollIntoView (a Tab, a driver's click) also scrolled the strip natively,
 *  so the next page added the transform to the scroll. The strip never scrolls now; the list tab still does. */
const card = (slug: string, name: string): TitleCard => ({ slug, name, label: name, thumbnail: '', heroPortrait: '', heroLandscape: '' });
const CARDS = [card('zone-a', 'Zone A'), card('zone-b', 'Zone B'), card('zone-c', 'Zone C'), card('zone-d', 'Zone D')];

test('row 3: a native scroll of the card strip snaps back, so the lit card stays the selected one', () => {
  installShards([]);
  const deck = buildTitleDeck({ cards: CARDS, active: null, strip: 4, onEnter: () => undefined });
  document.body.append(deck.root);
  const list = deck.root.querySelector<HTMLElement>('.ws-menu-cards');
  if (list === null) throw new Error('missing card strip');
  deck.select(1);
  list.scrollLeft = 426;
  list.dispatchEvent(new Event('scroll'));
  expect(list.scrollLeft).toBe(0);
  expect(deck.root.querySelector('.ws-menu-card.selected b')?.textContent).toBe('Zone B');
  expect(deck.root.querySelector('.ws-menu-play small')?.textContent).toMatch(/Zone B/u);
  deck.dispose(); document.body.replaceChildren();
});

test('row 3: the list tab keeps its own native scroll', () => {
  installShards([]);
  const deck = buildTitleDeck({ cards: CARDS, active: null, strip: 4, tabs: [{ id: 'all', label: 'ALL', cards: CARDS, list: true }], onEnter: () => undefined });
  document.body.append(deck.root);
  const list = deck.root.querySelector<HTMLElement>('.ws-menu-cards');
  if (list === null) throw new Error('missing card list');
  list.scrollLeft = 30;
  list.dispatchEvent(new Event('scroll'));
  expect(list.scrollLeft).toBe(30);
  deck.dispose(); document.body.replaceChildren();
});

test('row 3: the strip clips, so no focus scrolls it', () => {
  const css = readFileSync('src/client/engine/ui/styles/menu.css', 'utf8');
  expect(css).toMatch(/^\.ws-menu-cards \{[^}]*overflow: clip;/mu);
});
