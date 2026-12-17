import { QuestPageSchema } from '@wildshard/format/questPageComposition';
import * as v from 'valibot';
import { expect,test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { productPagePart } from '../src/shared/game/quest/tablePageParts';
import { builtFolder } from './fixtures/engine-lift/folder';

// HOST-AUDIT HA19 (Driftwood r28, `quests` on): the page composition is the quest table's `pages` row, admitted under the
// format's page schema (QuestTablePageSchema's `rows` is QuestPageCompositionSchema, which is QuestPageSchema), not a
// named file with its own defining JSON schema.
test('the published page continuation admits its document and refuses executable owners and corrupt loot', async () => {
  const product = await loadHeadlessFolder(builtFolder('driftwood-isle'));
  expect(product.hasFile('quests/page-composition.json')).toBe(false);
  const table = v.parse(v.object({ quests: v.object({ pages: v.tuple([v.object({ id: v.string() })]) }) }), product.section('quests/quests'));
  const page = v.parse(QuestPageSchema, productPagePart(product, 'pages', table.quests.pages[0].id));
  const rows = page.entryResources?.continuation;
  if (rows === undefined) throw new Error('Missing admitted page continuation');
  for (const bad of [
    { ...rows, owner: 'runtime', path: ['call'] },
    { ...rows, cosmetics: { ...rows.cosmetics, models: { hat: 4 } } },
    { ...rows, loot: { ...rows.loot, minimap: 'yes' } },
    { ...rows, collections: '../not-a-section?' },
  ]) {
    expect(v.safeParse(QuestPageSchema, { ...page, entryResources: { ...page.entryResources, continuation: bad } }).success).toBe(false);
  }
});
