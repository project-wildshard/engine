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

## A hold says why a step stopped

v0.1.126's first hold read "cook prefill: node did not finish", which
looked like the train giving up early, and its cook.lock pid was gone.
It was not: the prefill re-cooked 36 heads for 39 minutes (H13 moved the
validator) and exited 1 on the ABI 1 refusal; hold.txt kept the log's
tail, and the lock's pid was gone because the cook had ended. A failed
step's error now names its exit code or signal and its log's last error
line (release-train-proof.mjs stepFailure), so the HOLD line and its
receipt say why. writeHold still finds the log by `See <path>.log`.
