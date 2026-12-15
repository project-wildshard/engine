import { expect, test } from 'vitest';
import * as v from 'valibot';
import { ForestNativeInputsSchema } from '@wildshard/format/forestNativeInputs';

// HOST-AUDIT HA22: `data/physics.generated.json` is no registered name (no served head carries it); its schema stays.
const good = { version: 1, profile: 'native', notice: 'Original owner facts',
  kingHit: { head: [0, 2, 1], body: [[0, 1, -1], [0, 2, 0]], fore: [[-.2, 2, 1], [.2, 2, 1]], ribs: [0, 1, 1], radius: .4 },
  trees: [[0, 0, 1]], shelterTrees: [[0, 0, 1, 1, .5]],
  pieces: [{ id: 'paths', name: 'Paths', category: 'ground', file: 'physics/paths', colliders: 31, active: true, surface: 'ground' }] };

test('the full forest root retains bounds and refuses opaque owner fields', () => {
  for (const value of [{ ...good, callback: true }, { ...good, version: 2 },
    { ...good, kingHit: { ...good.kingHit, radius: 0 } }, { ...good, trees: [[0, 0, -1]] },
    { ...good, shelterTrees: [[0, 0, 1, 1, 2]] }, { ...good, pieces: [{ ...good.pieces[0], surface: 'private' }] },
    { ...good, pieces: [{ ...good.pieces[0], colliders: -1 }] },
    { ...good, pieces: [{ ...good.pieces[0], follows: { matrix: [1], rotation: true } }] },
    { ...good, pieces: [{ ...good.pieces[0], callback: () => 1 }] }]) {
    expect(v.safeParse(ForestNativeInputsSchema, value).success).toBe(false);
  }
  const { pieces: _pieces, ...partial } = good;
  expect(v.safeParse(ForestNativeInputsSchema, partial).success).toBe(false);
});
