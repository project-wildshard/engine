# 2026-11-29 A desktop's sets list a cooked image mount as its KTX2 alone

Meta ZONE-SIZE-LIMITS ZL14 (J544, J547: every zone fits 100 MB on phone and desktop). Measured from the live cook 1.21.0
manifests, Pine Hollow's desktop whole set was 412.4 MB on the wire, Nalati's 292.3 and Nine Dragon's 165.2. In Pine's,
53.8 MB were `tex/` JPGs listed beside their own desktop KTX2: `tex/leafy_grass/nor_gl.jpg` (6.0 MB) next to
`nor_gl-b66ba0a7.ktx2` (5.4 MB), and so on.

The 11-27 phone change (`phone-lists-ktx2-only`) left the desktop listing every image "for a GPU that can't sample KTX2".
A headless desktop Chromium boot of staging's Pine reports texture mode `ktx2` (auto: its zone has a KTX2 set), so the JPGs
are downloaded and never read. The fallback doesn't need them listed: the cook publishes every mount whether or not a set
names it (`classifyCookObjects`), and a phone-shaped boot of staging's Pine pinned to image mode
(`__wildshardHarness.textures = 'img'`), whose sets already leave these JPGs out, played with no missing read and no error.

`shardHalf`'s `tiered` now applies the phone's rule to the desktop: an image mount with a desktop KTX2 is listed as the
KTX2 alone, except the zone's own far impostor and a glTF's textures, which readers fetch raw. Cook 1.22.0. Guard:
`test/phone-ktx2-not-source.test.ts`, which fails without the change. `ship-zone-entry.mjs` also writes each boot's
reads by URL (`<slug>-<tier>-reads.json`), so a tier's download can be checked file by file.

Local cooks of the Pine Hollow 0.0.18 pin, engine main against this change: the desktop whole set 476.9 to 402.9 MB on
the wire and the desktop entry set 184.2 to 162.8; the phone sets are unchanged (92.2 entry, 124.5 whole). A local cook
reads larger than the live cook 1.21.0 (412.4 desktop whole), so compare local with local.
