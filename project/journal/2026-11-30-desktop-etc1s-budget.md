# Desktop ETC1S guard, back under its budget

> Written by: Claude (lane opus-etc1s-red, meta odd-jobs F16)

Main went red at 9f454171f (run 46356878111) on `test/desktop-etc1s.test.ts`: every case passed, but the file ran
262 s on CI against J193's 60 s file budget, which is red at 2x. 89870dd83 (meta ZONE-SIZE-LIMITS D2, ZL17) added it with a 2048 noise
PNG, and basisu's wasm encodes a 2048 UASTC with its mips five times across the three cases (the ETC1S encode runs
the UASTC one again, then re-encodes a level). Locally it took 79 s. No other commit in the window touched the
encoder or the test.

The fix keeps every assertion and shrinks the fixture: a 256 image with `desktopKtx2`'s floor argument at 128,
the seam desktop-half-textures already uses. The same halve-then-ETC1S path runs; 1.6 s locally. Turning the
lighter format off still fails the ETC1S and GLB cases.

## The fix's own run went red: the 262 s clock reached the shard planner

The fix's main run (46360316492) passed `tests (4)` but stopped CI shard 6 as STUCK at 240 s. The timings table
keeps each file's last passing clock, so the planner read desktop-etc1s at 262 s. One file alone past the bar is a
floor no shard count lowers; the AMBER fallback then took the fastest count, which is the first to reach that floor:
13 shards instead of the usual 24, every other shard packed to ~364 s. So the red was an interaction of two things:
89870dd83's slow file, and a planner that let one floor set the size of every shard.

The planner now holds a floor file's shard AMBER on its own and picks the fewest shards whose other walls (and the
floor shard's wall without the floor) keep the 230 s headroom. `test/test-timings.test.ts` replays it on the real
1,555-file inventory with a 262 s file; the old fallback fails it at 326 s.
