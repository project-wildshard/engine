# 2026-11-30 A specimen atlas downloads as its KTX2 alone

Meta ZONE-SIZE-LIMITS ZL23 (Cook 1.33.0). After ZL22 Nalati Grasslands' desktop whole set was 123.5 MB, over the 100 MB cap
(J544). It listed 29 painted atlases (`models/painted/atlas-*.png`, the specimen atlases of `world/dressing-*.json` and
`models/cover-*.json`) as raw PNG, 36.7 MB, beside their cooked KTX2 (4.8 MB); its phone listed 15 (8.6 MB). The specimen
reader (`specimenCatalogue.ts`) read each PNG only to hash it and find the KTX2 (`preparedAtlas`), and SF28 kept every named
image listed because a reader that names one may decode it.

- The reader finds an atlas's KTX2 by the hash in the image's content-addressed URL (`product.url`) and, on a page that loads
  KTX2, reads that file and never the image. A page that loads images reads the image as before.
- Admission leaves any image unread whose KTX2 the download lists and not the image (SF28 required a material table ref).
- The cook lists the KTX2 alone for a file named only as a specimen atlas row (`specimenAtlasOnly`); a file another row names
  too, such as a skin's map, keeps its image.

Local cooks of the pins, whole sets on the wire: Nalati desktop 123.5 to 86.9 MB, phone 74.6 to 66.0; entry desktop 58.2 to
50.3, phone 49.4 to 40.8. Pine Hollow has no specimen atlases. A local build serving only the listed files boots Nalati, Pine
and Nine Dragon on desktop and phone with no bad read; Nalati's desktop asked 14 atlas KTX2 and no atlas PNG.

Guards: `test/specimen-product-atlas.test.ts`, `test/stand-in-admission.test.ts`, `test/specimen-atlas-only.test.ts`.
