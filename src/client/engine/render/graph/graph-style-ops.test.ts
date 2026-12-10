// HOST-AUDIT HA7 (G5, G30): the look style's graph ops lower. A post graph reads one mask channel (`sceneMask`) from the
// frame's mask target; a material samples a declared world field (`worldField`) at a world x, z through its rectangle.
import { expect, test } from 'vitest';
import { GRAPH_STYLE_OPS } from '@wildshard/format/graphStyleOps';
import { emitGraphGlsl } from './glsl';
import * as THREE from 'three';
import { classicMaskMaterial, compileClassicGraph, GraphShaderMaterial } from './glslMaterial';
import { GraphMaskPrepass } from './glslPost';
import { drawingMaskPass } from '../maskPassFlag';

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

/** an unlit material writing `ink` and `wet` (and a cut-out), and one writing no mask */
const masked = { version: 1, kind: 'material', model: 'unlit', nodes: {
  c: { op: 'const', value: [0.2, 0.3, 0.4] }, half: { op: 'const', value: 0.5 }, two: { op: 'const', value: 2 } },
  stages: { surface: { colour: 'c', 'mask.ink': 'half', 'mask.wet': 'two' } } };
const plain = { version: 1, kind: 'material', model: 'unlit', nodes: { c: { op: 'const', value: [0.2, 0.3, 0.4] } }, stages: { surface: { colour: 'c' } } };

test('a graph material draws a mask variant writing its channels, clamped, 0 where it writes none; its own draw is unchanged', () => {
  const graph = compileClassicGraph(masked), without = compileClassicGraph(plain);
  expect(graph.material.maskTemplate?.built).toBe(null); // nothing is made until a mask pre-pass draws it
  const mask = classicMaskMaterial(graph.material), none = classicMaskMaterial(without.material);
  if (!(mask?.material instanceof GraphShaderMaterial) || !(none?.material instanceof GraphShaderMaterial)) throw new Error('Missing mask variants');
  expect(mask.writes).toBe(true);
  expect(mask.material.fragmentShader).toMatch(/gl_FragColor = clamp\(vec4\([^,]+, 0\.0, 0\.0, [^)]+\), 0\.0, 1\.0\);/u);
  expect(mask.material.fragmentShader).not.toContain('premultiplied_alpha_fragment');
  expect(mask.material.lights).toBe(false);
  expect(none.writes).toBe(false);
  expect(none.material.fragmentShader).toContain('gl_FragColor = vec4( 0.0 );');
  expect(graph.material.fragmentShader).not.toContain('clamp(vec4(');
  expect(classicMaskMaterial(new THREE.MeshBasicMaterial())).toBe(null);
  graph.material.dispose(); without.material.dispose();
});

test('a clone draws its own mask copy in step with its side, depth state, cutoff and tint', () => {
  const graph = compileClassicGraph(masked), clone = graph.material.clone();
  clone.side = THREE.DoubleSide; clone.alphaTest = 0.4; clone.polygonOffset = true; clone.polygonOffsetUnits = -2; clone.color.setRGB(1, 0, 0);
  const mask = classicMaskMaterial(clone)?.material;
  if (!(mask instanceof GraphShaderMaterial)) throw new Error('Missing mask copy');
  expect(mask).not.toBe(classicMaskMaterial(graph.material)?.material);
  expect([mask.side, mask.alphaTest, mask.polygonOffset, mask.polygonOffsetUnits]).toEqual([THREE.DoubleSide, 0.4, true, -2]);
  expect(mask.uniforms['wsMaterialColour']).toBe(clone.uniforms['wsMaterialColour']);
  expect(classicMaskMaterial(clone)?.material).toBe(mask);
  clone.copy(compileClassicGraph(plain).material);
  expect(clone.maskDraw).toBe(null); // a copy of another graph draws that graph's mask
  clone.dispose(); graph.material.dispose();
});

test('the mask pre-pass draws every mesh as its mask, leaves blends out and restores the scene and the renderer', () => {
  const scene = new THREE.Scene(), graph = compileClassicGraph(masked), background = new THREE.Color(0x123456);
  scene.background = background;
  const writer = new THREE.Mesh(new THREE.BoxGeometry(), graph.material), wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const glass = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true })), dust = new THREE.Points(new THREE.BufferGeometry());
  const under = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  dust.add(under); scene.add(writer, wall, glass, dust);
  const prepass = new GraphMaskPrepass(scene, new THREE.PerspectiveCamera()), before = new THREE.WebGLRenderTarget(2, 2);
  const renderer: unknown = Object.create(THREE.WebGLRenderer.prototype);
  if (!(renderer instanceof THREE.WebGLRenderer)) throw new Error('Missing renderer');
  let clear: [number, number] = [0x777777, 1], target: THREE.WebGLRenderTarget | null = before;
  const drawn: { writer?: unknown; wall?: THREE.Material; glass?: THREE.Material; dust?: THREE.Material; under?: THREE.Material; background?: unknown; clear?: [number, number]; flag?: boolean } = {};
  Reflect.set(renderer, 'shadowMap', { autoUpdate: true, needsUpdate: true });
  Reflect.set(renderer, 'getClearAlpha', () => clear[1]);
  Reflect.set(renderer, 'getClearColor', (into: THREE.Color) => into.setHex(clear[0]));
  Reflect.set(renderer, 'setClearColor', (colour: THREE.ColorRepresentation, alpha: number) => { clear = [new THREE.Color(colour).getHex(), alpha]; });
  Reflect.set(renderer, 'getRenderTarget', () => target);
  Reflect.set(renderer, 'getActiveCubeFace', () => 0);
  Reflect.set(renderer, 'getActiveMipmapLevel', () => 0);
  Reflect.set(renderer, 'setRenderTarget', (next: THREE.WebGLRenderTarget | null) => { target = next; });
  Reflect.set(renderer, 'clear', () => { drawn.clear = clear; });
  Reflect.set(renderer, 'render', () => {
    expect(target).toBe(prepass.target);
    expect(renderer.shadowMap.needsUpdate).toBe(false);
    Object.assign(drawn, { writer: writer.material, wall: wall.material, glass: glass.material, dust: dust.material, under: under.material, background: scene.background, flag: drawingMaskPass() });
  });
  prepass.render(renderer);
  expect(drawn.writer).toBe(graph.material.maskDraw);
  expect(drawn.wall).toMatchObject({ transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.ZeroFactor, depthWrite: true });
  expect(drawn.under).toBe(drawn.wall); // under a left-out drawable, still drawn
  expect([drawn.glass?.visible, drawn.dust?.visible]).toEqual([false, false]);
  expect([drawn.background, drawn.clear, drawn.flag]).toEqual([null, [0, 0], true]);
  expect([writer.material, wall.material instanceof THREE.MeshStandardMaterial, glass.material.transparent, scene.background, target, clear, drawingMaskPass()])
    .toEqual([graph.material, true, true, background, before, [0x777777, 1], false]);
  expect([renderer.shadowMap.autoUpdate, renderer.shadowMap.needsUpdate]).toEqual([true, true]);
  prepass.dispose(); graph.material.dispose();
});
