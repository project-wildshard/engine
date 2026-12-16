# HA13 (lane ha13-3): scene baked rows stand the baked feature

Driftwood's `world.baked` rows move into `world/scenes` as `bakedTiles`
(format 0.118). `withSceneBaked` stands the baked row from the section
during admission, as `withSceneDressing` stands the dressing, so the
same admission checks (files, looks) and the same installer run; scene
rows beside a plan row are refused. A native runtime's world build,
which reads the rows before any phase, reads both sources through
`declaredBakedRows`. The test compares the rows the installer is handed
and the rows the world build reads, from either source.
