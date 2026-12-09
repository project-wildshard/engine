// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { Scope } from '../src/shared/engine/app/scope';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { hostPlayerXp, XP_STEP } from '../src/server/game/shardfile/playerXp';
import { serveProgressReads } from '../src/client/game/shardfile/progressReads';
import { engineRead } from '../src/client/engine/ui/engineReads';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA30 (G19): the XP owner pays kills and closed quests by the `player/levels` sources, keeps XP in the room's
// save, and the page serves the `progress.*` reads from it.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const levels = { version: 1, top: 5, xp: [100, 300, 600, 1000], sources: [{ kind: 'kill', xp: 40, scale: 'level' }, { kind: 'quest', xp: 50 }] };
function shard(): Shardfile {
  const source = emptyShardfile({ slug: 'xp-fixture', name: 'XP fixture', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'rat', kind: 'boar', label: 'Rat', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [{ id: 'base', label: 'Rat', rarity: 'common', weight: 1, scale: [1, 1], hp: 10, mods: structuredClone(native.spec.mods) }] }];
  source.creatures.spawns = [{ id: 'rat:1', species: 'rat', variant: 'base', brain: null, strike: null, seed: 1, scale: 1, at: [3, 0, 3], yaw: 0 }];
  return source;
}

test('HA30: a kill and a closed quest pay their XP, and the room save keeps it', () => {
  const sim = createShardfileSim(shard(), new Map(), { rapier, sections: new Map([['player/levels', levels]]) });
  try {
    const lead = [...sim.host.players.values()][0], rat = sim.host.entities.get('rat:1'), owner = hostPlayerXp(sim.host);
    if (lead === undefined || rat === undefined || owner === undefined) throw new Error('Missing fixture');
    sim.host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: rat.combatActor(), amount: 100, point: rat.position.clone(), dir: new Vector3(0, 0, 1) });
    sim.host.step();
    expect(owner.xp(lead.id)).toBe(40);
    sim.host.events.emit('quest.step', { level: 'xp-fixture', quest: 'q', step: null, previous: 'last', player: lead.id });
    sim.host.events.flush('fixed.post');
    expect(owner.xp(lead.id)).toBe(90);
    owner.award(lead.id, 'craft');
    expect(owner.xp(lead.id), 'a kind with no source pays nothing').toBe(90);
    expect(owner.award(lead.id, 'kill', 2)).toBe(80);
    expect(owner.level(lead.id)).toBe(2);
    const adapter = sim.host.adapters.get(XP_STEP); if (adapter === undefined) throw new Error('Missing XP adapter');
    const saved = adapter.snapshot();
    owner.award(lead.id, 'quest');
    adapter.restore(saved);
    expect(owner.xp(lead.id)).toBe(170);
  } finally { sim.dispose(); }
});

test('HA30: the page serves the progress reads from the levels row and the XP line', () => {
  const scope = new Scope('progress-reads');
  let xp: number | undefined = 350;
  serveProgressReads(levels, () => xp, scope);
  expect([engineRead('progress.level'), engineRead('progress.xp'), engineRead('progress.xp.next')]).toEqual([3, 50, 300]);
  xp = 5000;
  expect([engineRead('progress.level'), engineRead('progress.xp.next')]).toEqual([5, undefined]);
  xp = undefined;
  expect(engineRead('progress.level'), 'no line yet: hidden').toBeUndefined();
  scope.dispose();
  expect(engineRead('progress.level')).toBeUndefined();
});
