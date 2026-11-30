# Desktop ETC1S guard, back under its budget

> Written by: Claude (lane opus-etc1s-red, meta odd-jobs F16)

Main went red at 9f454171f (run 46356878111) on `test/desktop-etc1s.test.ts`: every case passed, but the file ran
262 s on CI against J193's 60 s file budget, which is red at 2x. 89870dd83 (J550, ZL17) added it with a 2048 noise
PNG, and basisu's wasm encodes a 2048 UASTC with its mips five times across the three cases (the ETC1S encode runs
the UASTC one again, then re-encodes a level). Locally it took 79 s. No other commit in the window touched the
encoder or the test.

The fix keeps every assertion and shrinks the fixture: a 256 image with `desktopKtx2`'s floor argument at 128,
the seam desktop-half-textures already uses. The same halve-then-ETC1S path runs; 1.6 s locally. Turning the
lighter format off still fails the ETC1S and GLB cases.
