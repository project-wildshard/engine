// HOST-AUDIT HA12: a scene-row look reads the sky rig's key light and the frame's viewer as graph inputs, where a page
// field wrote them as params each frame (Pine's undergrowth tint and fade)
import { expect, test } from 'vitest';
import * as THREE from 'three';
import { compileClassicGraph } from '../src/client/engine/render/graph/glslMaterial';
import { serveViewInputs, viewInputs } from '../src/client/engine/world/viewInputs';
import { Scope } from '../src/shared/engine/app/scope';
import { GRAPH_OPS } from '@wildshard/format/materialGraph';
import type { GraphIr } from '@wildshard/format/materialGraph';

// The ops come with format 0.112; on the 0.111 pin the graph check refuses them, so this waits for the pin.
const admitted = 'keyLightColour' in GRAPH_OPS && 'viewerPosition' in GRAPH_OPS;

test.skipIf(!admitted)('keyLightColour and viewerPosition borrow the world sky rig and viewer by reference', () => {
  const ir = { version: 1, kind: 'material', model: 'unlit', nodes: {
    key: { op: 'keyLightColour' }, viewer: { op: 'viewerPosition' }, colour: { op: 'add', in: ['key', 'viewer'] },
  }, stages: { surface: { colour: 'colour' } } } as unknown as GraphIr;
  const material = compileClassicGraph(ir).material;
  const scope = new Scope('view-inputs'), sky = { sunColor: new THREE.Color(1, 0.5, 0.25), lamps: 1, night: 0 }, player = new THREE.Vector3(3, 4, 5);
  const late: { run?: () => void } = {};
  try {
    expect(material.uniforms['wsKeyLightColour']).toBe(viewInputs.keyLight);
    expect(material.uniforms['wsViewerPosition']).toBe(viewInputs.viewer);
    expect(viewInputs.keyLight.value.getHex()).toBe(0xffffff);
    serveViewInputs(sky, () => player, run => { late.run = run; }, scope);
    // the rig's own colour, live: the day moves it in place
    sky.sunColor.setRGB(0.2, 0.3, 0.4);
    expect(viewInputs.keyLight.value).toBe(sky.sunColor);
    late.run?.();
    expect(viewInputs.viewer.value.toArray()).toEqual([3, 4, 5]);
    scope.dispose();
    expect(viewInputs.keyLight.value.getHex()).toBe(0xffffff);
  } finally { material.dispose(); if (!scope.disposed) scope.dispose(); }
});
