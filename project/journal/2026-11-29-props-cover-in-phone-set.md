# The L1 props cover rides in every phone set

> Written by: Claude (opus-play30b), 2026-11-29. Meta PLAY-IN-30S TP16.

A shard that declares L1 props tiles draws every one of them before entry (`wholeRefinementCover`: "every parent precedes
entry"). A fence set lists only what its recording read, and Pine's fence predates that read, so a phone fetched its 16
LOD 1 props tiles (0.99 MB) one by one during world assembly, after its download had finished.

`shardHalf` now adds every LOD 1 props tile, with its additional files and their dependencies, to each set that is not
whole. LOD 0 props tiles stay the fence's call: which ones the resident ring reads depends on the spawn. Cook 1.30.0.
