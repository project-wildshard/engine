import { expect, test } from 'vitest';
import { BoxGeometry, InstancedMesh, MeshBasicMaterial } from 'three';
import { Scope } from '../src/shared/engine/app/scope';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import type { AmbientFlockDraw } from '../src/client/game/ambient/ambientFlock';
import { publishEntryOwner } from '../src/shared/game/shardfile/entryOwners';
import { lendViewDraw, viewDraw } from '../src/client/game/shardfile/clientViewProgram';

const mesh = (): InstancedMesh => new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 4);

test('a view batch reaches a lent draw, or the posed draw of a flock the scope published (HA16)', () => {
  const scope = new Scope('view-draws'), lent = mesh(), flock = mesh();
  try {
    lendViewDraw(scope, 'fire', lent);
    publishEntryOwner(scope, 'ambient-draw', 'birds', legacyDouble<AmbientFlockDraw>({ mesh: flock }));
    expect(viewDraw(scope, 'fire')).toBe(lent);
    expect(viewDraw(scope, 'birds')).toBe(flock);
    expect(() => viewDraw(scope, 'fish')).toThrow('View draw fish is not lent');
  } finally { scope.dispose(); }
  // the flock's scope ended: its draw is no longer there to move
  expect(() => viewDraw(scope, 'birds')).toThrow();
});

test('a lent draw wins over a flock of the same id; another scope sees neither', () => {
  const scope = new Scope('view-draws-owner'), other = new Scope('view-draws-other'), lent = mesh();
  try {
    publishEntryOwner(scope, 'ambient-draw', 'birds', legacyDouble<AmbientFlockDraw>({ mesh: mesh() }));
    lendViewDraw(scope, 'birds', lent);
    expect(viewDraw(scope, 'birds')).toBe(lent);
    expect(() => viewDraw(other, 'birds')).toThrow('not lent');
  } finally { scope.dispose(); other.dispose(); }
});
