# A phone set skips the desktop skins under a recorded read

> Written by: Claude (opus-play30b), 2026-11-29. Meta PLAY-IN-30S TP15.

Pine's phone manifest listed 42 creature skin maps (1024² RGBA PNGs, 19.7 MB) and the desktop skin GLBs under them, beside
the phone skins and phone KTX2s it draws. The phone never draws them: each look with a `phone` skin resolves to its phone
skin and phone variant table on a phone (`resolveSkinLookTier`). They came in through Pine's recorded fence, which holds
the looks' desktop head skin and desktop variant table JSON (the page reads a look's rows), and `entryReadSet` follows a
recorded file's dependencies with no tier check when the set is not whole. A whole set already drops what tier selection
says a tier never fetches (`tierLibrarySteps`).

`shardHalf` now applies the same verdict to entry and fence sets: a file tier selection marks off for the tier leaves the
set unless the fence recorded that file itself (DL22: a recorded read is a fact). Cook 1.26.0. The rule belongs in
shard-format's `entryReadSet`; until it moves there the cook applies it.
