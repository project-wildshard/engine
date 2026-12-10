// HOST-AUDIT HA28 (G25, format 0.101): a `setting` widget's write-back. The page sends the choice as the `setting` act (wire
// id 12: the widget id and the option's place); the authority checks it against the shard's widget rows and writes that
// player's `index` field and its options' quest flags, and refuses (and counts) a choice the rows don't declare.
// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as v from 'valibot';
import type { UiWidget } from '@wildshard/format/uiWidgets';
import { BitWriter } from '../src/shared/engine/net/bits';
import { decodeAct, encodeAct } from '../src/shared/engine/net/messages';
import { NetRoomActSchema, type NetSettingAct } from '../src/shared/engine/net/acts';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { netBuys } from '../src/shared/host/standalone/netInput';
import { questBooks } from '../src/shared/engine/quest/players';
import { DeclaredScriptWorld } from '../src/shared/engine/script/state';
import { hostSettingIndexes, installSettingWrites } from '../src/server/game/shardfile/settingWrites';
import { actMessage } from '../src/shared/engine/net/wireMessages';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createSimHost } from '../src/server/engine/sim';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { SIM_LEVEL } from './fixtures/sim-level/level';

const WIDGETS = [
  { kind: 'setting', id: 'pace', label: 'Pace', group: 'game', default: 'calm', writes: { state: 'pace', scope: 'player' }, index: { state: 'pace_at', scope: 'player' },
    options: [{ id: 'calm', label: 'Calm', flag: 'pace.calm' }, { id: 'brisk', label: 'Brisk' }, { id: 'wild', label: 'Wild', flag: 'pace.wild' }] },
  { kind: 'setting', id: 'local', label: 'Local', group: 'graphics', default: 'a', writes: { state: 'local', scope: 'player' }, options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
] as unknown as readonly UiWidget[];

test('the setting act crosses the wire and the room admits only its bounds', () => {
  const act: NetSettingAct = { kind: 'setting', seq: 9, id: 'pace', option: 2 };
  expect(decodeAct(new Uint8Array(encodeAct(new BitWriter(), act)))).toEqual(act);
  expect(v.safeParse(NetRoomActSchema, act).success).toBe(true);
  expect(v.safeParse(NetRoomActSchema, { ...act, option: 256 }).success).toBe(false);
  expect(v.safeParse(NetRoomActSchema, { ...act, id: '' }).success).toBe(false);
});

test('a choice writes that player’s index and flags; an undeclared one is refused and counted', async () => {
  const host = createSimHost(SIM_LEVEL, { rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    const writes: [string, string, number][] = [], lead = leadPlayer(host), routes = actRoutes(host);
    installSettingWrites(host, WIDGETS, { write: (player, field, value) => { writes.push([player, field, value]); return true; } });
    const flags = questBooks(host).of(lead.id).flags;
    netBuys(routes, [{ player: lead.id, acts: [{ kind: 'setting', seq: 1, id: 'pace', option: 2 }] }]);
    expect(writes).toEqual([[lead.id, 'pace_at', 2]]);
    expect([flags.has('pace.calm'), flags.has('pace.wild')]).toEqual([false, true]);
    routes.setting?.(lead.id, 'pace', 0);
    expect(writes.at(-1)).toEqual([lead.id, 'pace_at', 0]);
    expect([flags.has('pace.calm'), flags.has('pace.wild')]).toEqual([true, false]);
    const refused = routes.refused;
    // an option past the rows, a setting that writes nothing back, an unknown id, a player not in the world
    routes.setting?.(lead.id, 'pace', 3); routes.setting?.(lead.id, 'local', 1); routes.setting?.(lead.id, 'nope', 0); routes.setting?.('stranger', 'pace', 1);
    expect(routes.refused - refused).toBe(4);
    expect(writes).toHaveLength(2);
  } finally { host.dispose(); }
});

test('a world whose settings write nothing back takes no setting route; an index with no script state refuses the choice', async () => {
  const host = createSimHost(SIM_LEVEL, { rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    installSettingWrites(host, WIDGETS.slice(1), undefined);
    expect(actRoutes(host).setting).toBeNull();
    netBuys(actRoutes(host), [{ player: 'p', acts: [{ kind: 'setting', seq: 1, id: 'local', option: 0 }] }]);
    expect(actRoutes(host).refused).toBe(1);
    // with no script state an indexed choice is refused whole: no flag moves either
    installSettingWrites(host, WIDGETS, undefined);
    const lead = leadPlayer(host), before = actRoutes(host).refused;
    actRoutes(host).setting?.(lead.id, 'pace', 2);
    expect(actRoutes(host).refused - before).toBe(1);
    expect(questBooks(host).of(lead.id).flags.has('pace.wild')).toBe(false);
  } finally { host.dispose(); }
});

test('the script state writes a seated player’s declared field within its bounds', () => {
  const entity = { id: 1, name: 'actor', position: [0, 0, 0] as const, fields: {}, frozen: false, interactive: true };
  const world = new DeclaredScriptWorld({ fields: {}, archetypes: [], events: [], maxEntities: 1 }, [entity],
    { shared: [], player: [{ id: 1, name: 'pace.at', type: 'i32', min: 0, max: 2, default: 0, privacy: 'owner' }] }, new Map([[1, 'p1']]));
  world.writePlayerField('p1', 'pace.at', 2);
  expect(world.viewField('p1', 'player', 'pace.at')).toBe(2);
  expect(() => { world.writePlayerField('p1', 'pace.at', 3); }).toThrow();
  expect(() => { world.writePlayerField('p1', 'other', 1); }).toThrow();
  expect(() => { world.writePlayerField('nobody', 'pace.at', 1); }).toThrow();
});

// HA28, the send: the live wire codec (wire 1.6, arm 12) carries the act, and a room keeps each player's indexes in their
// account document, putting them back once the player's seat holds them
test('the live wire carries the setting act; the account document keeps and restores a player\'s index', async () => {
  expect(actMessage({ kind: 'setting', seq: 3, id: 'pace', option: 2 }).byteLength).toBeGreaterThan(0);
  const host = createSimHost(SIM_LEVEL, { rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    const lead = leadPlayer(host), values = new Map<string, number>(), key = (player: string, field: string): string => `${player}:${field}`;
    let seated = false;
    installSettingWrites(host, WIDGETS, { write: (player, field, value) => { if (!seated) return false; values.set(key(player, field), value); return true; },
      read: (player, field) => values.get(key(player, field)) });
    const indexes = hostSettingIndexes(host); if (indexes === undefined) throw new Error('No setting indexes');
    expect(indexes.save(lead.id), 'nothing chosen yet').toBeUndefined();
    seated = true; actRoutes(host).setting?.(lead.id, 'pace', 2);
    expect(indexes.save(lead.id)).toEqual({ pace_at: 2 });
    // a fresh seat: the restore waits until the seat holds the field, then writes it; an undeclared field drops
    values.clear(); seated = false;
    indexes.restore(lead.id, { pace_at: 1, other: 4 });
    expect(values.size).toBe(0);
    seated = true; host.step();
    expect(values.get(key(lead.id, 'pace_at'))).toBe(1);
    values.clear(); indexes.restore(lead.id, { pace_at: 3 });
    expect(values.size, 'an option the row lacks').toBe(0);
  } finally { host.dispose(); }
});
