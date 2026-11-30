# 2026-11-30 A download lists no file its page never reads

Meta ZONE-SIZE-LIMITS ZL24 (Cook 1.34.0). After ZL23 Pine Hollow's desktop whole set was 109.8 MB, the one set still over the
100 MB cap (J544). A local desktop boot read neither copy of three groups it listed:

- The cabin props' 1k JPGs, which a glTF names by URI and its loader fetches raw: their KTX2 was listed too (3.3 MB). The
  cook lists no KTX2 for an image a glTF names, on either tier.
- The splat ground's 12 layer images, which the desktop samples as their `#layer` KTX2 alone: the images were listed and
  read only by admission (5.1 MB). The desktop's sets list the KTX2 alone; admission leaves the image unread (ZL23's rule)
  and the material reads the layer's KTX2, or its image by product URL on a page that reads images (`splatStandIns`).
- The birds' posed atlas (1.6 MB PNG, 0.9 MB on the phone): `posedAtlas` looked its KTX2 up by the product URL, which no
  table key matches, so it always fetched the PNG. It now finds the KTX2 by the hash the URL carries (`blobUrlGpuFile`,
  shared with ZL23's specimen atlases), and the cook lists a posed library's tier atlas as its KTX2 alone.

Local cooks, whole sets on the wire: Pine desktop 109.8 to 99.9 MB, phone 93.4 to 92.5; entry desktop 66.8 to 56.0, phone
61.1 to 60.2. Nalati and Nine Dragon are unchanged. A listed-files build boots all three on desktop and phone with no bad
read; Pine's birds read their KTX2 on both tiers and no PNG.

Guards: `test/phone-ktx2-not-source.test.ts`, `test/splat-cooked-layer.test.ts`, `test/specimen-atlas-only.test.ts`,
`test/specimen-product-atlas.test.ts`.
