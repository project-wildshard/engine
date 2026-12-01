import { afterEach, expect, test, vi } from 'vitest';
import { Bone, BufferAttribute, BufferGeometry, Float32BufferAttribute, Mesh, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRigLoader } from '@wildshard/engine/anim/rigParser';
import { crowdRig } from '@wildshard/engine/game/looks/riggedHulls';
import { sdkBuiltAsset } from './fixtures/sdk-built/assets';

afterEach(() => { vi.restoreAllMocks(); });

/** The sdk-built hull, given the one-bone skin a crowd rig has. */
async function skinnedHull(): Promise<GLTF> {
  const file = await createRigLoader().parseBytesAsync(sdkBuiltAsset('hull.glb'), '');
  const source = file.scene.getObjectByName('source');
  if (!(source instanceof Mesh)) throw new Error('Missing parsed source mesh');
  const geometry: unknown = source.geometry, position: unknown = geometry instanceof BufferGeometry ? geometry.getAttribute('position') : undefined;
  if (!(geometry instanceof BufferGeometry) || !(position instanceof BufferAttribute)) throw new Error('Missing parsed positions');
  const weights = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) weights[i * 4] = 1;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(position.count * 4), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  const bone = new Bone(); bone.name = 'body';
  const skin = new SkinnedMesh(geometry, source.material);
  skin.add(bone); skin.bind(new Skeleton([bone])); file.scene.add(skin);
  return file;
}

// QA 11-30 row 7: phone WebKit could not finish Nalati from Driftwood. The page's crowd rig cache (Nalati's sheep) kept a rig
// past a same-page zone entry, which disposes the renderer that drew it; it forgot a rig only when its load failed.
test('QA 11-30 row 7: a crowd rig whose resources retired is read again, not handed on', async () => {
  let reads = 0;
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    expect(url).toBe('/crowd/sheep-lifetime.rigged.glb'); reads++;
    return skinnedHull();
  });
  const first = await crowdRig('/crowd/sheep-lifetime.rigged.glb');
  expect(await crowdRig('/crowd/sheep-lifetime.rigged.glb'), 'one read while it lives').toBe(first);
  expect(reads).toBe(1);
  // what the old renderer's disposal does to what it drew
  first.geometry.dispose();
  const next = await crowdRig('/crowd/sheep-lifetime.rigged.glb');
  expect(next).not.toBe(first);
  expect(reads).toBe(2);
  next.geometry.dispose();
});
