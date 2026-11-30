# Dunes refused on a KTX2 phone page: a GPU-mips sampler got a lossy file (QA 11-29 row 15)

> Written by: Claude

v0.1.104's staging zone-entry smoke held production on one crossing,
driftwood-isle to sunscar-dunes, `page.waitForFunction` timing out twice.
The tour only waits for play, so it never said why. A diagnostic copy
(console, navigations, a shot at the timeout) showed the crossing reloads
into Dunes and the page stops at "Signal Dunes could not load · Sampler
shardfile:e413480b…: GPU mips need a raw (uncompressed) KTX2".

e413480b is Dunes' fire flipbook. shard-dunes gives it a look sampler
`{filter: 'linear', mips: 'gpu'}`: upload level 0 raw and let the GPU build
the chain. The cook (SF16/SF17) encodes every image blob as KTX2 by the
role its use gives it, and only a ground's grain, trail and key-shadow
maps (or a graph param marked `data`) are data, written lossless under a
`#data` row. The fire book is a graph texture, so its row is lossy UASTC
(the phone's a 512 ASTC). A page reading images decodes the PNG and is
fine; a page reading KTX2 transcodes the lossy file into a
CompressedTexture and `applyTextureSampler` refuses it.

Which pages read KTX2: a phone whose estimate is over its cap, and (OF17)
any page of a device that already read the zone as KTX2. A fresh phone
entering Dunes reads images (ship-zone-entry passed). A Driftwood page
walking to the west gate holds Driftwood and its neighbours, goes over
the cap, reads Dunes' near view as KTX2, and the reload into Dunes keeps
that form: refused. Pinning KTX2 on a direct Dunes boot fails the same
way, on staging and on a local cook of main.

Fix: a blob ref whose sampler says `mips: 'gpu'` reads only a data map's
lossless row (`blobDataFile`), else no cooked file, so the page decodes
the image (the image page's path). Every other ref reads its row as
before. Guard: test/gpu-mips-blob.test.ts fails without it with the
staging message. zone-cook-entry gains `--tex ktx2|img` so a local proof
can enter a zone the way an over-cap phone does.

Left for the cook: encoding a GPU-mips blob losslessly (`#data`) would
let a KTX2 page skip the PNG decode; the client no longer depends on it.
