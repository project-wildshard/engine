import { expect, test } from 'vitest';
import type { WorldField } from '@wildshard/format/lookStyle';
import { compileClassicGraph } from './glslMaterial';
import { WorldFieldCells, worldFieldUniforms } from './worldFields';

// HOST-AUDIT HA7 (G30): a world field's cells, written by bodies and relaxing to rest, lent to every graph reading it.
const SNOW: WorldField = { id: 'test.snow', channels: 2, cell: 1, min: [-8, -8], max: [8, 8], rest: [1, 0], relax: 2, source: 'bodies',
  stamp: { channel: 0, value: 0, radius: 1.5 } };

test('a field starts at rest, a stamp writes its disc, and written cells relax back over relax seconds', () => {
  const field = new WorldFieldCells(SNOW);
  try {
    expect([field.width, field.depth]).toEqual([16, 16]);
    expect(field.at(0, 0, 0)).toBe(1);
    expect(field.at(0, 0, 1)).toBe(0);
    field.stamp(0.5, 0.5, 1.5, 0, 0);
    expect(field.at(0.5, 0.5, 0), 'the body\'s cell').toBe(0);
    expect(field.at(4.5, 4.5, 0), 'outside the disc').toBe(1);
    expect(field.at(0.5, 0.5, 1), 'other channels keep theirs').toBe(0);
    // a weaker write keeps the deeper mark
    field.stamp(0.5, 0.5, 1.5, 0, 0.8);
    expect(field.at(0.5, 0.5, 0)).toBe(0);
    field.update(1);
    expect(field.at(0.5, 0.5, 0), 'half way back after half the relax').toBeCloseTo(0.5, 1);
    field.update(1.1);
    expect(field.at(0.5, 0.5, 0)).toBe(1);
    expect(field.at(100, 100, 0), 'rest outside the field').toBe(1);
  } finally { field.dispose(); }
});

test('a lent field binds the same uniforms in every program that reads it, and goes back unbound when taken back', () => {
  const graph = { version: 1, kind: 'material', model: 'unlit', nodes: {
    p: { op: 'positionWorld' }, xz: { op: 'swizzle', in: ['p'], mask: 'xz' }, f: { op: 'worldField', name: 'test.snow', in: ['xz'] },
    c: { op: 'swizzle', in: ['f'], mask: 'xyz' } }, stages: { surface: { colour: 'c' } } };
  const field = new WorldFieldCells(SNOW), give = field.lend();
  const one = compileClassicGraph(graph).material, two = compileClassicGraph(graph).material;
  try {
    expect(one.uniforms['wsField_0']?.value).toBe(field.texture);
    expect(two.uniforms['wsField_0']).toBe(one.uniforms['wsField_0']);
    expect(worldFieldUniforms('test.snow').bounds.value.toArray()).toEqual([-8, -8, 8, 8]);
    expect(one.uniforms['wsFieldBounds_0']).toBe(worldFieldUniforms('test.snow').bounds);
    give();
    expect(one.uniforms['wsField_0']?.value).toBe(null);
    expect(worldFieldUniforms('test.snow').bounds.value.toArray()).toEqual([0, 0, 1, 1]);
  } finally { one.dispose(); two.dispose(); field.dispose(); }
});
