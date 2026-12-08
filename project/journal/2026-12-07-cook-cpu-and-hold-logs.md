# Cooks take CPU admission; a hold keeps its whole log

> Written by: Claude (opus-wasm-server), 2026-12-07.

v0.1.126's bridge train held at 17:05 Cancún in local QA: "bash
exited 1: ETIMEDOUT". browser-lane.sh gives local QA 20 minutes, and
it ran from about 16:45. K3 Driftwood chain (48 s) and K4 deep link
(38 s) had passed; the kill took the browser's CPU lease with it
("Browser admission lost"). Beside it ran three Driftwood cooks of
mine (cook-cache-proof's versioned cook and two cook prefills, on 4
and 9 cores), none under CPU admission, so the scheduler never
counted them and QA's browsers shared the Mac with them unannounced.

## Cooks hold a CPU grant

`cook-cpu.mjs` `withCookCpu(want, log, work)` holds a grant from the
machine's CPU scheduler (cpu-admission.mjs) for the cook's cores,
asks for at most the budget less a browser's four, and sets
WS_CPU_SLOTS while it runs so runJob bounds every job to the grant.
A busy machine is waited out in five-minute scheduler waits, six of
them. A hosted runner (GITHUB_ACTIONS) and a run that already spends
a grant (WS_CPU_SLOTS) cook as before.

It wraps the cooking in cook-prefill.mjs, cook-cache-proof.mjs,
ring-cook.mjs and release-placed-ready.mjs. The guard,
test/cook-cpu.test.ts, also reads every script under src/scripts
that cooks (createCookWorker, runJob, cookPrefill) and refuses one
without the grant, past a named list of fixture cooks and the box's
own cook-worker service.

## A hold copies its logs whole

The train removes its scratch on exit; hold.txt kept the last 200
lines of each log its reason named, and v0.1.126's local.log gave
11. writeHold now also copies each named log whole beside hold.txt
as `log-<n>-<name>` (its last 32 MiB if a log runs away), and
hold.txt says where. Guard: test/release-train.test.ts, the
writeHold case, reads the copy back after the log is deleted.
