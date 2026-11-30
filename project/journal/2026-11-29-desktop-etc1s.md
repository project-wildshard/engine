# 2026-11-29 The desktop downloads ETC1S textures

Meta ZONE-SIZE-LIMITS ZL17, J550 (Jake, 2026-11-29: "Yes, use ETC1S", on a board of 1:1 Pine crops of UASTC beside ETC1S).
After ZL15 and ZL16 Pine's desktop whole set was still 308 MB, three times the 100 MB cap (J544). Its textures were UASTC
with zstd, no RDO. On five Pine textures at their desktop size the wire was 5.57 MB UASTC, 4.87 MB UASTC with RDO and 1.12
MB ETC1S (quality 128, effort 2), with no change Jake could see at 1:1.

The cook now gives the desktop row of every image KTX2 an ETC1S file at the level the desktop reads, made from the UASTC
encode's own level (so a flip and a halving match), and keeps the UASTC file on the phone row: a phone trim leaves an ETC1S
file as it is, and the phone's ASTC 6x6 copy is cooked from UASTC. GLB images split the same way, two GLBs. Held rig maps,
data a shader decodes, stay UASTC. A desktop file that holds ETC1S is never the phone's master (`holdsEtc1s`). An ETC1S
encode whose size differs from the UASTC one is dropped and the desktop keeps the UASTC. three's KTX2Loader transcodes
ETC1S, so the client is unchanged. Cook 1.28.0.

The cook had grown Pine's GLBs from 40 MB of WebP and JPEG to 104 MB of UASTC; that is where most of the cut came from.

Local cooks of the pins, whole set on the wire, ZL16 to ZL17 (phone sets unchanged):

| Zone | Desktop whole | Desktop entry |
|---|---|---|
| Pine Hollow | 308.4 to 173.1 MB | 134.6 to 97.9 MB |
| Nalati Grasslands | 247.8 to 195.9 MB | 98.1 to 97.8 MB |
| Nine Dragon Stack | 85.4 to 56.8 MB | 23.3 to 23.2 MB |

Guard: `test/desktop-etc1s.test.ts`.
