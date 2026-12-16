// HOST-AUDIT HA21 (lane ha21): `state.records`, the generic successor of `state.adventure`. The old row named a fixed
// file (`quests/persistence.json`) for its saved-record policy; the new row carries the policy. The records stay in the
// same `state/state` fields under the same instance, so a save written by either row reads the same under the other.
import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { app } from '../src/client/engine/app/runtime';
import { Scope } from '../src/shared/engine/app/scope';
import { CLIENT_FEATURES, admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { bindAdventurePersistence } from '../src/shared/game/quest/persistence';
import { SAVED_RECORDS_FILE, declaredSavedRecords } from '../src/shared/game/quest/savedRecords';
import { serverSavedRecords } from '../src/server/game/quest/serverSavedRecords';
import { createShardFolder, type ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { bossesSave } from '../src/shared/game/saves';
import rows from './fixtures/engine-lift/forest-persistence.json' with { type: 'json' };
import { pinePin } from './fixtures/engine-lift/pins';

const source = pinePin.product.shardfile;
const adventure: Extract<ClientFeatureRow, { kind: 'state.adventure' }> = { kind: 'state.adventure', file: SAVED_RECORDS_FILE, id: 'progress', progress: true };
const records = { kind: 'state.records', id: 'progress', progress: true, records: rows } as Extract<ClientFeatureRow, { kind: 'state.records' }>;
const folder = (features: readonly ClientFeatureRow[], file: boolean): Pick<ShardFolder, 'has' | 'section' | 'json'> => ({
  has: (name: string): boolean => name === 'client/plan', section: (name: string): unknown => name === 'client/plan' ? { version: 1, features } : undefined,
  json: (name: string): Promise<unknown> => name === SAVED_RECORDS_FILE && file ? Promise.resolve(rows) : Promise.reject(new Error(`no file ${name}`)),
}) as unknown as Pick<ShardFolder, 'has' | 'section' | 'json'>;
const page = (file: boolean): ReturnType<typeof createShardFolder> => createShardFolder({ slug: 'pine-hollow', revision: 1, shardfile: source, sections: new Map(),
  files: new Map(file ? [[SAVED_RECORDS_FILE, { hash: 'h', url: 'h' }]] : []), read: () => Promise.reject(new Error('no read')) });

test('the records row installs where the adventure row did, with its progress binding', () => {
  const old = CLIENT_FEATURES['state.adventure'], next = CLIENT_FEATURES['state.records'];
  expect([next.phase, next.rank, next.lifetime, next.sections, next.preparePlay?.rank]).toEqual([old.phase, old.rank, old.lifetime, old.sections, old.preparePlay?.rank]);
  expect(next.preparePlay?.when?.(records)).toBe(true);
  expect(next.preparePlay?.when?.({ ...records, progress: undefined } as never)).toBe(false);
});

test('the policy is the row\'s own, or the old row\'s file; never both', async () => {
  expect(await declaredSavedRecords(records, () => Promise.reject(new Error('no file read')))).toEqual(rows);
  expect(await declaredSavedRecords(adventure, name => Promise.resolve(name === SAVED_RECORDS_FILE ? rows : null))).toEqual(rows);
  expect(await serverSavedRecords(folder([records], false))).toEqual(rows);
  expect(await serverSavedRecords(folder([adventure], true))).toEqual(rows);
  await expect(serverSavedRecords(folder([adventure, records], true))).rejects.toThrow('saved-record');
  await expect(serverSavedRecords(folder([], false))).rejects.toThrow();
});

test('a plan naming both saved-record rows is refused', () => {
  expect(() => admitClientPlan({ version: 1, features: [adventure, records] }, page(true))).toThrow('saved-record');
});

test('a save written under either row reads the same under the other, both ways', async () => {
  const scopes = [new Scope('ha21-a'), new Scope('ha21-b'), new Scope('ha21-c')];
  const instance = 'test-ha21-records', boss = { 'antler-king': { defeated: true, rewardTaken: false, kills: 1 } };
  try {
    expect(bossesSave.write(boss, instance)).toBe(true); // the oldest layout, seeded once at first binding
    const before = bindAdventurePersistence({ app, scope: scopes[0]! }, source, await declaredSavedRecords(adventure, () => Promise.resolve(rows)), instance);
    expect(before.bosses.read()).toEqual(boss);
    const after = bindAdventurePersistence({ app, scope: scopes[1]! }, source, await declaredSavedRecords(records, () => Promise.reject(new Error('no file'))), instance);
    expect(after.bosses.read()).toEqual(boss);
    const paid = { 'antler-king': { defeated: true, rewardTaken: true, kills: 2 } };
    expect(after.bosses.write(paid)).toBe(true);
    const back = bindAdventurePersistence({ app, scope: scopes[2]! }, source, await declaredSavedRecords(adventure, () => Promise.resolve(rows)), instance);
    expect(back.bosses.read()).toEqual(paid);
  } finally { for (const scope of scopes) scope.dispose(); bossesSave.write({}, instance); }
});
