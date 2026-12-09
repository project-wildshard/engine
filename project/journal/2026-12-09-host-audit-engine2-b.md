# HOST-AUDIT, second engine lane, second session (2026-12-09, lane ha-engine2)

Rows HA11, HA7, HA14 and HA28's engine leftovers, beside `ha-engine`
(releases, the format pin, the Phase B readers). This lane lands on
main and rides ha-engine's releases; it cuts none and moves no pin.

## HA11: the library's GLBs at admission

- The folder already refused a `models/library` row naming a file the
  product does not hold. Now the Node/CI asset validation also reads
  the bytes (`shared/game/models/libraryGlb.ts`, called from
  `validateCheckedFolderAssets`):
  - each GLB a row draws is a glTF 2 GLB with a JSON chunk;
  - the mesh a row, a lod, a shadow proxy or a mesh collider names is
    in its file, as a node's name or a mesh's own name;
  - every declared vertex channel rides each primitive the row (and
    each lod, which draws with the same material) draws, at its width;
  - a socket's `bone` is a joint of a skin in the row's GLB.
- The channel's glTF name was not written down. `aName` (what a graph's
  `attribute` reads) is the custom attribute `_NAME`: glTF wants the
  underscore, and the format's sway already calls its channel `_SWAY`.
  Format should say so in the row's doc comment.
