# ENGINE-BENCHMARKS moves to engine (lane opus-eb-build)

- Jake approved the rewritten plan at 16:07 Cancún (D3 to D6). Every row is engine-only, so it moves
  from meta's parked folder to `docs/plans-jake/` here; meta keeps a moved-stub. Rows EB15 to EB19
  tick in this copy.

## EB15: the Node tick runner

- `net-bots`' room loop (32 NetClient bots over DirectLoopback on a pinned product) moved out of the
  Vitest fixture into `test/fixtures/roomTick.ts`, plain checks instead of `expect`, so a plain Node
  process can run it; `netBots.ts` re-exports it and the room tests read the same.
- `src/scripts/bench/tick.mjs <slug>` builds the checkout's server code with build-server's `--entry`
  (rolldown, about a second) and runs the room in a fresh process per run: every tick kept, p50/p95/
  p99/mean, a digest of the serialized snapshot, the wire bytes. Across runs: median of run medians and
  the relative MAD as noise. Equal digests across runs are the proof of the same work.
- Load: one cpu-admission slot, a load line of cores/4 + 1 (the bench's own process), `disturbed` when
  crossed. `--smoke` never refuses: it proves the bench, not a time. Timing runs on hosted macOS
  through `bench.yml`.

## EB16: commit A/B compare

- `tick.mjs compare <A> <B> <slug>` exports both commits with `git archive` (as mmo-bots'
  `--server-from`), copies today's harness in so an older tag runs today's loop, installs and builds
  each, then runs ABBA pairs. Verdict policy (tick-stats.mjs): past max(2 %, 3 x noise) with 4 of 5
  pairs agreeing, else no change; different digests read "not the same work". A local smoke of
  v0.1.118 against v0.1.119 built both and read the same digest.
- `--patch-b` applies a patch to B's tree: the planted 1 ms (test/fixtures/bench/plant-1ms.patch) is a
  scratch commit that never leaves the runner. First try read "no change": `git apply` inside this
  checkout's tmp/ silently skipped every path outside the folder; GIT_CEILING_DIRECTORIES plus a
  reverse `--check` now prove it applied.
- Hosted macOS reads a 1-minute load of 37 to 40 on 3 cores with only the bench running (run
  47205358424), so the load line would refuse every run there: on a GitHub-hosted runner the load is
  recorded, not applied. Mossgate has no `sim/runtime-plan` section, so it can't run headless: the
  bench's slugs are Sunscar and Driftwood.
