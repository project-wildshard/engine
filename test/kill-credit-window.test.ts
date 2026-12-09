// oxlint-disable-next-line import/no-nodejs-modules -- The real cell runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { SaveStore } from '../src/shared/engine/saves/store';
import { CREDIT_PREFIX, questBooks } from '../src/shared/engine/quest/players';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import { KILL_CREDIT } from '../src/server/game/shardfile/killCredit';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA14 (HD38): `items.credit`. A hit's causer keeps the kill for `seconds`; with `environment` the world's
// finishing blow in that time is theirs. Past the window, or a world death without `environment`, it is everyone's.
const rapier = loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
function shard(credit: { seconds: number; environment: boolean } | undefined) {
  const source = emptyShardfile({ slug: 'credit-window', name: 'Credit window', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'wolf', kind: 'boar', label: 'Wolf', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [{ id: 'base', label: 'Wolf', rarity: 'common', weight: 1, scale: [1, 1], hp: 40, mods: structuredClone(native.spec.mods) }] }];
  source.creatures.spawns = [{ id: 'wolf:1', species: 'wolf', variant: 'base', brain: null, strike: null, seed: 1, scale: 1, at: [4, 0, 6], yaw: 0 }];
  if (credit !== undefined) source.items.credit = credit;
  return source;
}

async function finish(credit: { seconds: number; environment: boolean } | undefined, wait: number): Promise<{ lead: boolean; other: boolean; saved: unknown }> {
  const cell = await openCellWorld({ instance: 'credit-window' }, { shard: shard(credit), assets: new Map(), sections: new Map(), rapier: await rapier } as never,
    undefined, { saves: new SaveStore({ local: null, session: null }), lone: false, pageless: true });
  try {
    const { host } = cell, lead = [...host.players.values()][0], body = host.entities.get('wolf:1');
    if (lead === undefined || body === undefined) throw new Error('Missing fixture');
    const other = host.addPlayer('p2', { x: 2, y: 0, z: 2 });
    host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: body.combatActor(), amount: 20, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    cell.step([]);
    const saved = host.adapters.get(KILL_CREDIT)?.snapshot();
    for (let tick = 1; tick < wait; tick++) cell.step([]);
    host.combat.hit({ source: 'env', sourceTags: ['dmg.fall'], target: body.combatActor(), amount: 30, point: body.position.clone(), dir: new Vector3(0, -1, 0) });
    expect(body.alive).toBe(false);
    cell.step([]);
    const books = questBooks(host), flag = `${CREDIT_PREFIX}wolf:1`;
    return { lead: books.of(lead.id).flags.has(flag), other: books.of(other.id).flags.has(flag), saved };
  } finally { cell.dispose(); }
}

test('a world finish inside the credit window is the causer\'s; past it, or without environment, everyone\'s', async () => {
  const inside = await finish({ seconds: 2, environment: true }, 30);
  expect([inside.lead, inside.other]).toEqual([true, false]);
  expect(inside.saved).toEqual([['wolf:1', expect.any(String), expect.any(Number)]]);
  expect(await finish({ seconds: 2, environment: true }, 180)).toMatchObject({ lead: true, other: true });
  expect(await finish({ seconds: 2, environment: false }, 30)).toMatchObject({ lead: true, other: true });
  // No `credit`: the default rule, the meaningful share, for as long as the body lives
  expect(await finish(undefined, 180)).toMatchObject({ lead: true, other: false, saved: undefined });
});
