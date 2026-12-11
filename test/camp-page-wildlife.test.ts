import { expect, test, vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import type { ShardContext } from '../src/client/game/shard/context';
import { CLIENT_FEATURES } from '../src/client/game/shardfile/clientPlan';

// Lane nalati-walk (HOST-AUDIT HA15's page half): a shard that declares camps stands its bodies from them, but its page keeps
// the wildlife the riding, taming, elite and stealth entries borrow. Skipped, Nalati's camps build stopped in phone WebKit at
// "Wildlife feature is not installed".
const installs = vi.hoisted(() => [] as unknown[]);
vi.mock('../src/client/game/population/wildlifeFeature', () => ({ installClientWildlife: (_ctx: unknown, row: unknown) => { installs.push(row); } }));

const row = { kind: 'population.wildlife', file: 'actors/wildlife.json', crowd: { json: 'actors/herd.json', binary: 'actors/herd.bin' },
  navSteer: false, frame: { id: 'shard.steppe.wildlife', after: [], before: [] } } as const;
const camp = { id: 'herd-a', species: 'horse', count: { min: 2, max: 3 }, area: { kind: 'disc', x: 0, z: 0, radius: 20 } };

test.each([['camps', [camp]], ['rows only', []]])('a page of %s installs its wildlife', async (_name, camps) => {
  installs.length = 0;
  const scope = new Scope('camp-page-wildlife'), resident = new Scope('camp-page-resident');
  const ctx = { scope, product: { shardfile: { creatures: { camps, spawns: [] } } } } as unknown as ShardContext;
  await CLIENT_FEATURES['population.wildlife'].install(ctx, row as never, resident);
  expect(installs).toEqual([row]);
});
