// HOST-AUDIT HA21 (lane ha21, the delete): `state.records` is the one saved-record row. `state.adventure` and its fixed
// file `quests/persistence.json` are deleted: a plan naming the old kind is refused by name, and the room reads the
// policy only from the row. The records stay in the same `state/state` fields, so a save made before reads the same.
import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { app } from '../src/client/engine/app/runtime';
import { Scope } from '../src/shared/engine/app/scope';
import { CLIENT_FEATURES, admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { bindAdventurePersistence } from '../src/shared/game/quest/persistence';
import { declaredSavedRecords } from '../src/shared/game/quest/savedRecords';
import { serverSavedRecords } from '../src/server/game/quest/serverSavedRecords';
import { createShardFolder, type ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { bossesSave } from '../src/shared/game/saves';
import rows from './fixtures/engine-lift/forest-persistence.json' with { type: 'json' };
import { pinePin } from './fixtures/engine-lift/pins';

const source = pinePin.product.shardfile;
const adventure = { kind: 'state.adventure', file: 'quests/persistence.json', id: 'progress', progress: true } as const;
const records = { kind: 'state.records', id: 'progress', progress: true, records: rows } as Extract<ClientFeatureRow, { kind: 'state.records' }>;
const folder = (features: readonly unknown[]): Pick<ShardFolder, 'has' | 'section'> => ({
  has: (name: string): boolean => name === 'client/plan', section: (name: string): unknown => name === 'client/plan' ? { version: 1, features } : undefined,
}) as unknown as Pick<ShardFolder, 'has' | 'section'>;
const page = (): ReturnType<typeof createShardFolder> => createShardFolder({ slug: 'pine-hollow', revision: 1, shardfile: source, sections: new Map(),
  files: new Map([['quests/persistence.json', { hash: 'h', url: 'h' }]]), read: () => Promise.reject(new Error('no read')) });

test('state.adventure is retired: no entry, and a plan naming it is refused by name', () => {
  expect(Object.hasOwn(CLIENT_FEATURES, 'state.adventure')).toBe(false);
  expect(() => admitClientPlan({ version: 1, features: [adventure] }, page())).toThrow(/HA21|Invalid type/u); // the format's refusal first
  expect(CLIENT_FEATURES['state.records'].preparePlay?.when?.(records)).toBe(true);
});

test('the room reads the policy from the row only', async () => {
  expect(await serverSavedRecords(folder([records]))).toEqual(rows);
  await expect(serverSavedRecords(folder([]))).rejects.toThrow('state.records');
});

test('a save made before reads the same through the row', () => {
  const scope = new Scope('ha21-delete'), instance = 'test-ha21-delete', boss = { 'antler-king': { defeated: true, rewardTaken: false, kills: 1 } };
  try {
    expect(bossesSave.write(boss, instance)).toBe(true);
    expect(bindAdventurePersistence({ app, scope }, source, declaredSavedRecords(records), instance).bosses.read()).toEqual(boss);
  } finally { scope.dispose(); bossesSave.write({}, instance); }
});
