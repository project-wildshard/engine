import sharp from 'sharp';
import {beforeAll, expect, it} from 'vitest';
import {desktopKtx2} from '../src/cook/game/cookedKtx2';
import {loadBasisuImageKtx2, type ImageKtx2Encode} from '../src/cook/game/imageKtx2Wasm';

// Meta ZONE-SIZE-LIMITS ZL19: a tier's sets list a cooked image as its KTX2 alone (ZL14), so the tier must load KTX2. Nalati
// Grasslands names no `textures` in `data.tiers`, and staging's desktop booted it as images ("has no KTX2 set for this tier"),
// reading raw files its sets never counted; a local build that serves only the listed files 404ed its crowd GLBs.

let encode: ImageKtx2Encode, png: Uint8Array;
const page = (tiers?: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify({version: 1, slug: 'z', data: tiers === undefined ? {} : {tiers},
  native: {ktx2: {$call: 'pageModeKtx2', args: [{shard: {phone: {}, desktop: {}}, grid: {phone: {}, desktop: {}}}]}}}));
const tiersOf = (bytes: Uint8Array | undefined): unknown => (JSON.parse(new TextDecoder().decode(bytes)) as {data: {tiers?: unknown}}).data.tiers;

beforeAll(async () => {
  encode = await loadBasisuImageKtx2();
  png = new Uint8Array(await sharp(Buffer.alloc(64 * 64 * 3, 120), {raw: {width: 64, height: 64, channels: 3}}).png().toBuffer());
}, 60_000);

it('declares KTX2 on each tier given KTX2 rows, beside the tier\'s other knobs', () => {
  const cooked = desktopKtx2(page({phone: {msaa: 2}, desktop: {msaa: 4}}), [{url: '/assets/z/tex/rock.png', read: () => png}], encode);
  expect(tiersOf(cooked?.discovery)).toEqual({phone: {msaa: 2, textures: 'ktx2'}, desktop: {msaa: 4, textures: 'ktx2'}});
}, 60_000);

it('makes the tiers when the document names none, and keeps a tier\'s own choice', () => {
  expect(tiersOf(desktopKtx2(page(), [{url: '/assets/z/tex/rock.png', read: () => png}], encode)?.discovery))
    .toEqual({desktop: {textures: 'ktx2'}, phone: {textures: 'ktx2'}});
  expect(tiersOf(desktopKtx2(page({desktop: {textures: 'img'}}), [{url: '/assets/z/tex/rock.png', read: () => png}], encode)?.discovery))
    .toEqual({desktop: {textures: 'img'}, phone: {textures: 'ktx2'}});
}, 60_000);
