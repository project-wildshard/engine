// oxlint-disable-next-line import/no-nodejs-modules -- Exercise complete independent worlds with the shipped native Wasm.
import { readFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Search the engine's sources for a body type change.
import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { Physics } from '../src/shared/engine/physics/Physics';
import { loadRapier } from '../src/shared/engine/physics/rapier';

test('no engine code changes a rigid body\'s type, and Physics keeps its kinematic bodies', async () => {
  const sources = spawnSync('git', ['grep', '-l', 'setBodyType(', '--', 'src'], { encoding: 'utf8' }).stdout.trim();
  expect(sources).toBe('');
  const R = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))), physics = new Physics(R);
  const deck = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  physics.world.createRigidBody(R.RigidBodyDesc.dynamic()); physics.world.createRigidBody(R.RigidBodyDesc.fixed());
  expect([...physics.kinematic.keys()]).toEqual([deck.handle]);
  const back = new Physics(R, physics.world.takeSnapshot());
  expect([...back.kinematic.keys()]).toEqual([deck.handle]);
  physics.world.removeRigidBody(deck); expect(physics.kinematic.size).toBe(0);
  back.dispose(); physics.dispose();
});
