// HOST-AUDIT HA7 (G5, G30): the look style's graph ops lower. A post graph reads one mask channel (`sceneMask`) from the
// frame's mask target; a material samples a declared world field (`worldField`) at a world x, z through its rectangle.
import { expect, test } from 'vitest';
import { GRAPH_STYLE_OPS } from '@wildshard/format/graphStyleOps';
import { emitGraphGlsl } from './glsl';
import { compileClassicGraph } from './glslMaterial';

test('sceneMask reads its channel of the mask target, at the fragment or a given uv', () => {
  const glsl = emitGraphGlsl({ version: 1, kind: 'post', nodes: {
    s: { op: 'sceneColour' }, rgb: { op: 'swizzle', in: ['s'], mask: 'xyz' },
    ink: { op: 'sceneMask', name: 'ink' }, wet: { op: 'sceneMask', name: 'wet', in: [[0.25, 0.5]] },
    k: { op: 'mul', in: ['rgb', 'ink'] }, o: { op: 'add', in: ['k', 'wet'] } }, stages: { post: { colour: 'o' } } });
  const code = JSON.stringify(glsl);
  expect(code).toContain('texture(wsMask, ');
  expect(code).toContain(').r');
  expect(code).toContain('vec2(0.25, 0.5)).a');
  expect([...glsl.uniforms.values()].find(u => u.name === 'wsMask')).toMatchObject({ from: 'host', host: 'mask', type: 'sampler2D' });
});

test('worldField samples the field\'s cells through its rectangle, and binds to nothing until the field owner lends it', () => {
  const graph = { version: 1, kind: 'material', model: 'unlit', nodes: {
    p: { op: 'positionWorld' }, xz: { op: 'swizzle', in: ['p'], mask: 'xz' }, f: { op: 'worldField', name: 'snow.depth', in: ['xz'] },
    c: { op: 'swizzle', in: ['f'], mask: 'xyz' } }, stages: { surface: { colour: 'c' } } };
  const glsl = emitGraphGlsl(graph), uniforms = [...glsl.uniforms.values()];
  expect(uniforms.filter(u => u.from === 'field')).toEqual([
    { name: 'wsField_0', type: 'sampler2D', from: 'field', field: 'snow.depth', part: 'cells' },
    { name: 'wsFieldBounds_0', type: 'vec4', from: 'field', field: 'snow.depth', part: 'bounds' },
  ]);
  const { material } = compileClassicGraph(graph);
  expect(material.fragmentShader).toContain('wsFieldBounds_0.zw - wsFieldBounds_0.xy');
  expect(material.uniforms['wsField_0']?.value).toBe(null);
  material.dispose();
});

test('the lowering takes every style op the format admits', () => {
  expect(Object.keys(GRAPH_STYLE_OPS).sort()).toEqual(['sceneMask', 'worldField']);
});
