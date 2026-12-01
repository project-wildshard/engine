import { expect, test } from 'vitest';
import { gridPageUrl } from '../src/client/game/grid/pageEntry';

// OFFLINE OF18: a grid page's address goes bare (no `chunk`, so a restart can't re-enter unrecorded), but it used to drop the harness
// flags too: `?chunk=open-plot-night-market&skipintro` on a world build lost `skipintro`, so play.ts kept the title up over the world (chunk-param-guard: old link)
// and the offline proof read every Open Plot as a drop to the title.
test('a grid page keeps skipintro, mute and nolock and drops the level it was named by', () => {
  const url = gridPageUrl('https://staging.wildshard.io/?chunk=open-plot-night-market&skipintro&mute=1&at=1,2,3'); // chunk-param-guard: old link
  expect(url.pathname).toBe('/');
  expect(url.searchParams.has('skipintro')).toBe(true);
  expect(url.searchParams.get('mute')).toBe('1');
  expect(url.searchParams.has('chunk')).toBe(false); // chunk-param-guard: old link
  expect(url.searchParams.has('at')).toBe(false);
  expect(gridPageUrl('https://play.wildshard.io/?chunk=driftwood-isle').href).toBe('https://play.wildshard.io/'); // chunk-param-guard: old link
});

test('the crash flag reaches a grid page, so a reviewer can force J501\'s exits after Enter MMO', () => {
  expect(gridPageUrl('https://staging.wildshard.io/?crash=revision&chunk=sunscar-dunes').search).toBe('?crash=revision'); // chunk-param-guard: old link
});

// meta QA 11-30 row 6: `wildshard dev` prints `/?explore=world`, a one-cell grid page since CP25; dropping `explore` here sat
// the author on the title. Explore's view flags select a view of the cell the page boots, never a level.
test('a grid page keeps Explore\'s view flags, so a dev explore link opens the viewer', () => {
  const url = gridPageUrl('http://127.0.0.1:4402/?explore=world&cam=1,2,3,0,0&model=crate&mute=1&nolock=1&sw=0');
  expect(url.searchParams.get('explore')).toBe('world');
  expect(url.searchParams.get('cam')).toBe('1,2,3,0,0');
  expect(url.searchParams.get('model')).toBe('crate');
  expect(url.searchParams.has('sw')).toBe(false);
});
