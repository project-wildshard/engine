import { expect, test } from 'vitest';
import { questFigureFiles } from './questFigureFiles';

// HOST-AUDIT HA22 (HA11, HA13): the quest composition reads the catalogue and model rows its row names, so a zone can
// move them under the format's generic `people/catalogue/<id>` and `models/world-scenes/<id>` folders.
test('a figures row that names its catalogue and model rows is read by those names', () => {
  expect(questFigureFiles({ file: 'people/cards/crew.json', catalogue: 'people/catalogue/crew.json', models: 'models/world-scenes/site.json' }))
    .toEqual({ figures: 'people/cards/crew.json', catalogue: 'people/catalogue/crew.json', models: 'models/world-scenes/site.json' });
});

test('a served head that names neither reads the old fixed names', () => {
  expect(questFigureFiles({ file: 'quests/page.json' }))
    .toEqual({ figures: 'quests/page.json', catalogue: 'people/catalogue.json', models: 'models/world-scenes.json' });
});
