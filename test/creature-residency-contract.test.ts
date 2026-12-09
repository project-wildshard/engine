import { installKitSpecies } from './fixtures/kitSpecies';
import { installWorldRegistry } from '@wildshard/engine/world/registry';
import { afterEach, expect, test, vi } from 'vitest';
import { Vector3 } from 'three';
import { Scope } from '@wildshard/engine/app/scope';
import { app } from '@wildshard/engine/app/runtime';
import { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { manager } from '@wildshard/engine/test/manager';
import { bindFlatTerrain } from '@wildshard/engine/test/terrain';

installWorldRegistry();
installKitSpecies();

const cleanup: (() => void)[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const stop of cleanup.splice(0).reverse()) stop(); });

function fixture() {
  cleanup.push(bindFlatTerrain({ heightAt: () => 0, normalAt: () => [0, 1, 0], waterLevel: () => -100 }));
  const scope = new Scope('creature-residency-contract'); cleanup.push(() => { scope.dispose(); });
  scope.expose(app, 'levelScope', scope); scope.expose(app, 'physics', null);
  const f = scope.run(() => manager()); cleanup.push(() => { f.game.playerScope.dispose(); });
  const animal = scope.run(() => f.manager.spawn('bear', 0, 200, 0, 'brown', { y: 0 }));
  return { ...f, animal, scope };
}

test('a bound page view borrows authored hit and lock ports without a second owner', () => {
  const f = fixture(), saved = f.animal.snapshot();
  const core = new AnimalSim({ kind: saved.kind, label: saved.label, variant: saved.variant, rarity: saved.rarity,
    hp: saved.motion.maxHp, aggressive: saved.flags.aggressive, dims: f.animal.dims, mods: saved.mods }, saved.motion.seed,
    saved.motion.scale, f.animal.entityId, { heightAt: () => 0, random: () => .5 });
  core.restore(saved); f.animal.bindSimulation(core);
  const hits = { volumes: [{ part: 'head', multiplier: 2, radius: .3, halfLength: 0 }], segment: (_index: number, a: Vector3, b: Vector3) => { a.copy(core.position); b.copy(a); } };
  const locks = { names: ['chest'], point: (_index: number, out: Vector3): Vector3 => out.copy(core.position).add(new Vector3(0, 1, 0)) };
  core.bindHitVolumes(hits); core.bindLockPoints(locks);
  expect(f.animal.hitVolumes).toBe(hits); expect(f.animal.lockPoints).toBe(locks);
  expect(f.animal.snapshot()).toEqual(core.snapshot()); expect(core.snapshot()).toEqual(saved);
  expect(f.animal.lockPoints?.point(0, new Vector3()).y).toBe(core.position.y + 1);
});

test('a bound page rig takes the actual compiled host scale once', () => {
  const f = fixture(), original = f.animal.snapshot(), saved = { ...original, motion: { ...original.motion, scale: 2.4 } };
  const core = new AnimalSim({ kind: saved.kind, label: saved.label, variant: saved.variant, rarity: saved.rarity,
    hp: saved.motion.maxHp, aggressive: saved.flags.aggressive, dims: f.animal.dims, mods: saved.mods }, saved.motion.seed,
    saved.motion.scale, f.animal.entityId, { heightAt: () => 0, random: () => .5 });
  core.restore(saved); f.animal.bindSimulation(core);
  expect(f.animal.scale).toBe(2.4); expect(f.animal.mesh.scale.toArray()).toEqual([2.4, 2.4, 2.4]);
  expect(f.animal.position).toBe(core.position); expect(f.animal.snapshot()).toEqual(saved);
});
