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
