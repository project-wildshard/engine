# release-now --cut: a bridge release at a named commit

> Written by: Claude (opus-wasm-server), 2026-12-07.

WASM-HOST's cutover (v0.1.126 from 808892d06) held at the cook prefill:
production's live heads for far-reach (845f773a) and sunscar-dunes
(724d296d) are v0.1.125's pins, which carry ABI 1 decision rows, and a
tree without ABI 1 (H13, f43882827) cannot cook them. The box carries
players from those heads at go-live (FR-A17), so the fix is a bridge:
release the last commit before the deletion (7ff6ebf33, every zone
re-pinned on ABI v2, census empty), so production's heads reach v2 on an
engine that still runs ABI 1; the cutover follows from main.

release-now always cut the newest green main commit. `--cut=<full sha>`
names one: only that commit's CI runs are eligible (parseCut, cutRuns),
and the train takes it as its intended source through WS_RELEASE_CUT
(release-train-proof.mjs trainCut). A prepared tag's own commit still
wins, so a held release resumes where it was cut. Tests in
test/release-now.test.ts and test/release-train.test.ts.
