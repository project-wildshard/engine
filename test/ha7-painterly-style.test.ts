// HOST-AUDIT HA7 (`look.painterly`, G5): a painterly shard may name no `look.painterly` page row; its light is then the
// `look/look` style's `painterly` lighting preset (format 0.110's `ha7-look-style` writes the row's shade and rim
// there). Lane f114-pins2 retired the migration proof (every pinned product with the row, run without it on the style the
// repair writes, installs the same light): from Nalati r31 no pin ships a `look.painterly` row. What stays is the
// admission law: only the painterly preset installs a painterly light. HA7's delete (D15): the page row is refused.
import { expect, test } from 'vitest';
import type { EngineFeatureRow } from '../src/shared/game/shardfile/engineFeatureRow';
import type { LookStyle } from '@wildshard/format/lookStyle';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { withStylePainterly } from '../src/client/game/looks/stylePainterly';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';

type Lighting = NonNullable<LookStyle['lighting']>;

/** A product with an empty shard and this look style and plan. */
function product(lighting: Lighting | undefined): Parameters<typeof admitClientPlan>[1] {
  const shardfile = emptyShardfile({ slug: 'orchard', name: 'Orchard', author: 'Test', revision: 1, seed: 1 });
  const look = lighting === undefined ? shardfile.look : { ...shardfile.look, style: { lighting } as LookStyle };
  return createShardFolder({ slug: 'orchard', revision: 1, shardfile: { ...shardfile, look }, sections: new Map(), files: new Map(),
    read: () => Promise.reject(new Error('no file read')) });
}
const painterlyRows = (features: readonly { readonly kind: string }[]): readonly EngineFeatureRow[] =>
  features.filter(row => row.kind === 'look.painterly') as readonly EngineFeatureRow[];

test('the page row is refused, and no style or another preset installs no painterly light (HA7 delete)', () => {
  const row = { kind: 'look.painterly', shadeTint: [0.1, 0.2, 0.3], rimColor: [1, 1, 1], wind: { x: 1, z: 0, strength: 1 } } as const;
  // Format 0.121 refuses the kind (0.120 admits it and the engine refuses it); a row that got past it is refused by name.
  expect(() => admitClientPlan({ version: 1, features: [row] }, product({ preset: 'painterly', params: { shade: [0, 0, 0] } })))
    .toThrow(/Invalid type|look\.painterly page row is deleted/u);
  expect(() => withStylePainterly([row as unknown as EngineFeatureRow], { preset: 'painterly', params: { shade: [0, 0, 0] } } as Lighting)).toThrow(/look.painterly page row is deleted/u);
  expect(painterlyRows(admitClientPlan({ version: 1, features: [] }, product(undefined)).features)).toEqual([]);
  expect(painterlyRows(admitClientPlan({ version: 1, features: [] }, product({ preset: 'toon' })).features)).toEqual([]);
  expect(() => admitClientPlan({ version: 1, features: [] }, product({ preset: 'painterly', params: { warm: 0.4 } })))
    .toThrow(/painterly preset param warm/u);
});
