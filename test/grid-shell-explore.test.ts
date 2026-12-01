// meta QA 11-30 row 6: on a grid page the session's manifest is the neutral shell (gridPageShell), and play.ts opens a
// `?explore=` route only when that manifest declares Explore. The shell dropped the home's `uses`, so `wildshard dev`'s
// explore link (a one-cell grid page since CP25) sat on the title. The shell keeps the home's Explore and nothing else of `uses`.
import { expect, test } from 'vitest';
import { gridPageShell } from '../src/client/game/grid/pageShell';
import type { ShardManifest } from '../src/client/game/shard/manifest';

const home = (extra: Partial<ShardManifest>): ShardManifest => ({
  slug: 'reference-browser', name: 'Reference Browser', seed: 1, biome: 'Authored world', blurb: '', card: {},
  sky: {}, spawn: { x: 0, z: 0, yaw: 0 }, ...extra,
}) as unknown as ShardManifest;

test('the grid shell keeps its home\'s Explore, so the page\'s explore route opens the viewer', () => {
  const art = { art: { world: 'w.jpg', models: 'm.jpg', sets: 's.jpg', practice: 'p.jpg' } };
  const shell = gridPageShell(home({ uses: ['spawns', 'quests', 'explore', 'practice'], explore: art as never }));
  expect(shell.uses).toEqual(['explore']);
  expect(shell.explore).toEqual(art);
});

test('a home without Explore gives its shell none', () => {
  const shell = gridPageShell(home({ uses: ['spawns'] }));
  expect(shell.uses).toBeUndefined();
  expect(shell.explore).toBeUndefined();
});
