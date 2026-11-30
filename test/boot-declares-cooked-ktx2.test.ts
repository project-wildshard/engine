import { expect, test } from 'vitest';
import { declareTotals, sizeDeclaredFiles, type ChunkFiles } from '../src/client/engine/boot/bytes';
import { registerGpuFiles } from '../src/client/engine/boot/gpuFiles';
import { initializeTier } from '../src/client/engine/core/tier';
import { installAssetTables } from '../src/shared/engine/boot/tables';

// Meta FAST-ENGINE-RELEASE FER15: a cooked zone's discovery rows were resolved against its shard build's own KTX2 table,
// which holds none of the cook's KTX2, so Pine's ktx2 rows named `….sky.jpg`. The cook lists a cooked image as its KTX2
// alone (ZL14), so nothing sized the image and the nightly's phone Explorer stopped on "sky declares
// /assets/pine-hollow/hdri/qwantani_sunset_puresky_2k.sky.jpg but public/assets has no such file". A page that loads KTX2
// declares the stand-in its download lists; an image the download lists itself (a glTF's own texture) stays an image.
const SKY = '/assets/fer15-fixture/hdri/sunset.sky.jpg';
const BARK = '/assets/fer15-fixture/tex/fir_bark/diffuse.jpg';
const MOSS = '/assets/fer15-fixture/tex/moss/diffuse.jpg';
const MOSS_LAYER = '/assets/fer15-fixture/tex/moss/diffuse.layer.t16384-ed4107f1.ktx2';
const PHONE = { [SKY]: '/assets/fer15-fixture/hdri/sunset.sky.t512-a5aad40b.ktx2', [BARK]: '/assets/fer15-fixture/tex/fir_bark/diffuse.t512-89c3b9ab.ktx2',
  [MOSS]: '/assets/fer15-fixture/tex/moss/diffuse.t512-1adde68e.ktx2', [`${MOSS}#layer`]: MOSS_LAYER };
const DESKTOP = { [SKY]: '/assets/fer15-fixture/hdri/sunset.sky-ec653309.ktx2', [BARK]: '/assets/fer15-fixture/tex/fir_bark/diffuse-0123abcd.ktx2' };
initializeTier('phone');
installAssetTables({ bytes: {}, versions: {}, music: {}, sfx: {}, packs: {} });
registerGpuFiles({ phone: PHONE, desktop: DESKTOP });
const cooked = PHONE;
// what the zone's download lists: the sky only as its KTX2, the bark (read raw by its glTF) only as the image, the moss (a
// ground layer, as Pine's phone reads `fir_bark`) only as its layer KTX2
const listed: Readonly<Record<string, number>> = { [cooked[SKY] ?? '']: 9_000, [BARK]: 4_000, [MOSS_LAYER]: 6_000 };
const size = (url: string): Promise<number | undefined> => Promise.resolve(listed[url]);
const empty: ChunkFiles = { sky: [], baked: [], terrain: [], trees: [], physics: [], cabins: [], props: [], art: [], music: [], sfx: [] };

test('a page loading KTX2 declares the listed KTX2 for an image its discovery rows still name', async () => {
  const files: ChunkFiles = { ...empty, sky: [SKY], trees: [BARK, MOSS] };
  await sizeDeclaredFiles(files, size, 'ktx2');
  expect(files.sky).toEqual([cooked[SKY]]);
  expect(files.trees).toEqual([BARK, MOSS_LAYER]);
  expect(declareTotals(files).trees).toEqual({ bytes: 10_000, files: 2 });
  expect(declareTotals(files).sky).toEqual({ bytes: 9_000, files: 1 });
});

test('a page loading images still refuses an image nothing lists', async () => {
  const files: ChunkFiles = { ...empty, sky: [SKY] };
  await sizeDeclaredFiles(files, size, 'img');
  expect(files.sky).toEqual([SKY]);
  expect(() => declareTotals(files)).toThrow(`boot: sky declares ${SKY} but public/assets has no such file`);
});
