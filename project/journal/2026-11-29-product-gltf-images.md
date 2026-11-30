# A product glTF's images ride with it

> Written by: Claude (opus-play30b), 2026-11-29. Meta PLAY-IN-30S TP11.

The cook already listed the images a `.gltf` mount names beside it in each phone set, because its loader fetches each
URI as it is. A product glTF, a cooked GLB blob, was not read the same way. Pine's cabin-materials crate, barrel, bucket
and hatchet are GLB blobs whose JSON names 12 1k JPG mounts by absolute URI (`/assets/pine-hollow/models/...`). No phone
list carried those JPGs, so a phone read 2.2 MB after its download on every visit, the return visit too (play30's new
"files it does not list" count found them).

`shardHalf` now reads each `glb` or `bin` blob's JSON chunk (`glbJson`) for mount images and lists them in any set whose
entry read set holds that blob. Cook 1.25.0. The phone's unused `.t512` KTX2s of those JPGs stay listed: swapping the
crate's raw JPGs for them is a look change that waits on Jake's board.
