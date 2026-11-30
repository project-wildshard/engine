# 2026-11-30 Material blobs, baked prop materials and splat layers download as ETC1S on desktop

Meta ZONE-SIZE-LIMITS ZL21 and ZL22, under meta ZONE-SIZE-LIMITS D2 (Cook 1.32.0, with ZL20). After ZL17 Pine's desktop whole set was 173.1 MB. Three kinds of texture
had stayed out of the ETC1S pass:

- Material image blobs (`blobKtx2`) kept one UASTC file, full size, for both tiers, and only the phone left the raw image out
  of its sets (SF28). A local desktop boot of Pine asked 114 raw blob images, 28.7 MB, through the folder reader, which
  reads every listed image at admission. The desktop now gets an ETC1S file halved as ZL15 halves a mount, and SF28's rule
  applies to the desktop: a material's image whose KTX2 is listed is not.
- `baked/prop-materials` GLBs carry UASTC KTX2 images in the source (21.7 MB on Pine's desktop), and the GLB pass encoded
  only PNG, JPEG and WebP. The encoder now turns a UASTC KTX2 into ETC1S from its own level; a GLB only the desktop's pass
  changes keeps no phone row, so the phone reads it as before.
- Splat-layer blobs (about 1.4 MB each) are a texture array's layers, which share one GPU format: they go ETC1S at full size
  only when every layer has an ETC1S file.

Data maps stay lossless. Local cooks of the pins, whole sets on the wire, the ZL17 cook against this one (main's other cook
commits, which trim phone sets, landed between them):

| Zone | Desktop whole | Desktop entry | Phone whole |
|---|---|---|---|
| Pine Hollow | 173.1 to 109.8 MB | 97.9 to 64.9 | 112.3 to 91.5 |
| Nalati Grasslands | 195.9 to 124.1 | 97.8 to 58.2 | 108.4 to 74.6 |
| Nine Dragon Stack | 56.8 to 53.4 | 23.2 to 22.7 | 34.8 to 34.8 |

Guards: `test/desktop-etc1s.test.ts`, `test/phone-ktx2-not-source.test.ts`.
