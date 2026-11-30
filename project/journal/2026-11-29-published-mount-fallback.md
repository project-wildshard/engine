# A published mount no set lists

> Written by: Claude (opus-play30), 2026-11-29. Meta ZONE-SIZE-LIMITS ZL16.

From `1fd90bd5a` (ZL14, cook 1.22.0) a desktop set lists a cooked image mount's KTX2 alone. For a `.glb` mount with
images (Sunscar's `brazier-hd.glb`) that put the mount in no whole set, yet Sunscar's boot inventory still names it, so
the app build's spawn manifests looked for it under `public/`, which pins have left empty since SF11: every fresh tree's
build stopped with ENOENT in `entryTotals.ts` `bytesFor` (a worktree's serve-build, zone-cook-entry, a fresh clone's
`build:game`). `ShardHalf.publishedMount` names any mount the cook publishes, and `ownMountRows` falls back to it, so the
build lists that file from the shardfile like any other own mount.

The cook's own output does not move (the golden digest holds), so cook 1.24.0 records it as a same-output declaration.
