// HOST-AUDIT HA12 (cabin life, `hearth`): Pine's hearth smoke read the sky's lamp curve and night as params its forest
// page wrote each frame; as graph inputs a look on generic scene rows reads them from the world's sky rig itself
import { expect, test } from 'vitest';
import * as THREE from 'three';
import { compileClassicGraph } from '../src/client/engine/render/graph/glslMaterial';
import { serveViewInputs, viewInputs } from '../src/client/engine/world/viewInputs';
import { Scope } from '../src/shared/engine/app/scope';
import { GRAPH_OPS } from '@wildshard/format/materialGraph';
import type { GraphIr } from '@wildshard/format/materialGraph';

// The ops come with format 0.114; on an older pin the graph check refuses them, so this waits for the pin.
const admitted = 'lampLevel' in GRAPH_OPS && 'nightLevel' in GRAPH_OPS;

test.skipIf(!admitted)('lampLevel and nightLevel read the world sky rig live', () => {
  const ir = { version: 1, kind: 'material', model: 'unlit', nodes: {
    lamps: { op: 'lampLevel' }, night: { op: 'nightLevel' }, glow: { op: 'mul', in: ['lamps', 'night'] }, colour: { op: 'combine', in: ['glow', 'glow', 'glow'] },
  }, stages: { surface: { colour: 'colour' } } } as unknown as GraphIr;
  const material = compileClassicGraph(ir).material;
  const scope = new Scope('lamp-night'), sky = { sunColor: new THREE.Color(1, 1, 1), lamps: 0.25, night: 0.5 };
  try {
    expect(material.uniforms['wsLampLevel']).toBe(viewInputs.lamps);
    expect(material.uniforms['wsNightLevel']).toBe(viewInputs.night);
    // no world served: the lamps are full and it is day, as `SkyRig` reads with no clock
    expect([viewInputs.lamps.value, viewInputs.night.value]).toEqual([1, 0]);
    serveViewInputs(sky, () => new THREE.Vector3(), () => undefined, scope);
    expect([viewInputs.lamps.value, viewInputs.night.value]).toEqual([0.25, 0.5]);
    // live: the day's clock moves the rig, the next frame's uniform follows with no write
    sky.lamps = 0.75; sky.night = 1;
    expect([viewInputs.lamps.value, viewInputs.night.value]).toEqual([0.75, 1]);
    scope.dispose();
    expect([viewInputs.lamps.value, viewInputs.night.value]).toEqual([1, 0]);
  } finally { material.dispose(); if (!scope.disposed) scope.dispose(); }
});
