import { AnimalHerdView } from '../../client/engine/entities/AnimalHerdView';
import { RowBodies } from '../../client/engine/entities/RowBodies';
import { fakeWorld } from './world';
import { app } from '../../client/engine/app/runtime';

/**
 * A real creature-body owner (`RowBodies`, what a page's `play.animals` is) on a fake world, without the canvas-only blood
 * presentation. HOST-AUDIT HA3 moved it off the retired test-only manager. The caller owns active-shard/physics cleanup.
 */
export function manager(): ReturnType<typeof fakeWorld> & { manager: RowBodies; advance: (n: number) => void } {
  const f = fakeWorld(), view = new AnimalHerdView(f.game.scene, f.sky, { style: 'toon', render: { lowPoly: true, waitForModels: false, furRim: false, tintRange: 0.3, oneMaterial: true } });
  const m = new RowBodies(view, app);
  Reflect.set(view, 'blood', { update: (): void => undefined, burst: (): void => undefined });
  f.game.onUpdate((dt, t) => { m.update(dt, t, f.player.position); }, 'manager', true);
  return { ...f, manager: m, advance(n): void { for (let i = 0; i < n; i++) f.game.advance(1 / 60); if (f.game.dead) throw new Error('manager fixture faulted'); } };
}
