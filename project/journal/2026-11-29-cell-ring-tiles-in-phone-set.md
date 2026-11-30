# A whole-cell ring's fine tiles ride in every phone set

> Written by: Claude (opus-play30c), 2026-11-29. Meta PLAY-IN-30S TP16.

After the L1 props cover joined Pine's phone set, a WebKit first visit still read 17 LOD 0 tiles (0.25 MB) that its
phone list did not name, one by one after the download: the 5 x 5 ring around the spawn tile and two tiles past it.
The plan's first idea was to re-record Pine's fence on today's client. That would only move the line: Pine declares
`ring: 'cell'`, so its phone draws every fine tile in full and retires none (`ringRadius`), and how many of the 64 it
reaches before PLAY depends on the clock. The rest stream in just after PLAY, which J546 rules out.

So the cook rule follows the ring, not a recording: a shard whose ring is the whole cell carries every LOD 0 tile (props
and ground) in each set that is not whole. A ring around the player still leaves its far tiles to the fence. Cook 1.31.0.
