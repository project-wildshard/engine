import { expect, test } from 'vitest';
import { GLTFLoader, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gltfKtx2Reads, installGltfKtx2 } from './ktx2';
import { registerGpuFiles, setTexturePolicy } from '../boot/gpuFiles';

// PLAY-IN-30S TP17 (J553): on a page that loads KTX2, every GLTFLoader the game makes carries the hook, and a phone asks
// the phone table for a glTF image's stand-in under the image's path plus `#gltf`, the row the cook writes for the images
// a product GLB names.
const OTHER = '/assets/pine-hollow/models/stone_fire_pit/textures/stone_fire_pit_diff_1k.jpg';
const DIFF = '/assets/pine-hollow/models/hatchet/textures/hatchet_diff_1k.jpg', KTX2 = '/assets/pine-hollow/models/hatchet/textures/hatchet_diff_1k.t512-0123abcd.ktx2';

test('a phone on KTX2 names the stand-in, a desktop asks nothing, and every GLTFLoader carries the hook', async () => {
  registerGpuFiles({ phone: { [`${DIFF}#gltf`]: KTX2, [OTHER]: KTX2 }, desktop: { [`${DIFF}#gltf`]: KTX2 } });
  setTexturePolicy('ktx2');
  const phone = gltfKtx2Reads('phone');
  expect(phone.standIn(DIFF)).toBe(KTX2);
  // an image the cook gave no `#gltf` row (a `.gltf` mount's, as Pine's fire pit) reads as three does, whatever its plain row
  expect(phone.standIn(OTHER)).toBeUndefined();
  expect(gltfKtx2Reads('desktop').standIn(DIFF)).toBeUndefined();
  installGltfKtx2(GLTFLoader);
  const loader = new GLTFLoader().setKTX2Loader({} as never); // the page's KTX2 loader needs a GPU; none is read here
  let seen: GLTFParser | undefined;
  loader.register(parser => { seen = parser; return { name: 'fixture-seen' }; });
  await loader.parseAsync(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [] }], scene: 0 }), '');
  expect(Object.keys(seen?.plugins ?? {})).toContain('WS_gltf_ktx2_textures');
});
