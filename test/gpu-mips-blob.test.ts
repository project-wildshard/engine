// QA 11-29 row 15: a look sampler that builds its mips on the GPU (`mips: 'gpu'`) takes raw texels only. The cook named a
// lossy KTX2 for staging's Dunes fire book (a graph texture, so not a data map), and every phone page that read Dunes as
// KTX2 refused the zone: "Sampler shardfile:e413480b…: GPU mips need a raw (uncompressed) KTX2" (v0.1.104's held
// driftwood-isle to sunscar-dunes crossing). Such a ref now reads a data map's lossless row or decodes its image; every
// other ref still reads the cook's KTX2.
import { afterEach, expect, test, vi } from 'vitest';
import { CompressedTexture, DefaultLoadingManager, Texture } from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import * as ktx2 from '../src/client/engine/core/ktx2';
import { blobDataFile, registerGpuFiles } from '../src/client/engine/boot/gpuFiles';
import { Scope } from '../src/shared/engine/app/scope';
import type { Renderer } from '../src/client/engine/render/renderer';
import { emptyShardfile } from '../src/shared/host/author';
import { contentHash } from '../src/shared/game/shardfile/contentHash';
import { parseFamilyMaterial } from '@wildshard/format/materialFamilies';
import { clientMaterials, gpuMipsFile } from '../src/client/game/shardfile/clientMaterials';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import { ktx2Fixture } from './helpers/ktx2Fixture';

const PNG = (seed: number): Uint8Array => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed]);
const COLOUR = 'a'.repeat(64), GRAIN = 'b'.repeat(64), FIRE = 'c'.repeat(64);

// the setup file's storage stubs stay: only this file's own globals go back
const held = new Map<string, unknown>();
const stub = (name: string, value: unknown): void => { if (!held.has(name)) held.set(name, Reflect.get(globalThis, name)); Reflect.set(globalThis, name, value); };
afterEach(() => { for (const [name, value] of held) Reflect.set(globalThis, name, value); held.clear(); vi.restoreAllMocks(); });

test('a GPU-mips ref reads only a data map\'s lossless row; any other ref reads its row', () => {
  const lossy = `/shardfiles/z/blobs/image/${GRAIN}.png`, data = `/shardfiles/z/blobs/image/${FIRE}.png#data`;
  const table = { [lossy]: `/assets/z/blobs/${GRAIN}-00000000.ktx2`, [data]: `/assets/z/blobs/${FIRE}-11111111.ktx2` };
  registerGpuFiles({ phone: table, desktop: table });
  expect(blobDataFile(GRAIN)).toBeUndefined();
  expect(blobDataFile(FIRE)).toBe(table[data]);
  const file = gpuMipsFile({ [GRAIN]: { mips: 'gpu' }, [FIRE]: { mips: 'gpu' } }, () => '/lossy.ktx2');
  expect([COLOUR, GRAIN, FIRE].map(file)).toEqual(['/lossy.ktx2', undefined, table[data]]);
});

test('on a page that loads KTX2, a GPU-mips map with a lossy row decodes its image; the colour map transcodes', async () => {
  // the cook's lossy KTX2, served under its content name as readCookedTexture checks it
  const cooked = ktx2Fixture(7), url = `/assets/z/blobs/x-${(await contentHash(cooked)).slice(0, 8)}.ktx2`;
  const fetched: string[] = [];
  stub('fetch', async (input: string) => { fetched.push(input); return new Response(Uint8Array.from(cooked)); });
  stub('createImageBitmap', async () => ({ width: 4, height: 4, close: () => undefined }));
  vi.spyOn(DefaultLoadingManager, 'resolveURL').mockImplementation(path => path);
  vi.spyOn(ktx2, 'detectKtx2Support').mockImplementation(loader => loader);
  vi.spyOn(KTX2Loader.prototype, 'parse').mockImplementation((_buffer, resolve) => {
    resolve?.(new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4));
  });
  const source = emptyShardfile({ slug: 'gpu-mips', name: 'GPU mips', author: 'Test', seed: 1, revision: 1 });
  source.look.materials['ground'] = parseFamilyMaterial({ family: 'pbr', maps: { colour: COLOUR, normal: null, orm: null },
    ground: { grain: { map: GRAIN, mean: 0.5, glintMean: 0, strength: 1 } } });
  source.look.samplers = { [GRAIN]: { wrap: 'repeat', mips: 'gpu' } };
  const scope = new Scope('gpu-mips');
  try {
    const result = await clientMaterials(source, new Map([[COLOUR, PNG(1)], [GRAIN, PNG(2)]]), legacyDouble<Renderer>({}), scope,
      { graphs: false, blobFile: () => url });
    expect(fetched).toHaveLength(1);
    expect(result.textures.get(COLOUR)).toBeInstanceOf(CompressedTexture);
    const grain = result.textures.get(GRAIN);
    expect(grain).toBeInstanceOf(Texture);
    expect(grain).not.toBeInstanceOf(CompressedTexture);
    expect(grain?.generateMipmaps).toBe(true);
  } finally { scope.dispose(); }
});
