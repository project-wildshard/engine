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

## EB17: save snapshot cost

- Every bench run now saves the room after its timed ticks (test/fixtures/bench/saveCycle.ts):
  snapshot, serialize, decode and restore into a fresh resident, timed apart, plus the serialized
  length. The restored host's own save must be the same string, or the run fails. Locally Sunscar after
  60 ticks saves 477,432 chars (the region ceiling is 524,288): snapshot 5 ms, serialize 34 ms, decode
  16 ms, restore 23 ms on a loaded MacBook.
- The length is exact, so it is a soft budget `save/<slug>/chars` (caps.json `hard: null`, D5);
  budgets.yml reads it for Sunscar and Driftwood after one full run each. A failed read sets
  SAVE_UNREAD and fails the judge, as Pine's boot does. The times stay out of baselines and show only
  as B/A ratios in the compare.

## EB18: cook seconds trend

- `src/scripts/cook-seconds.mjs` lists every pin's cook indexes in the cooked store (R2 with the cook
  keys, as the prefill reads it, or a folder store) and prints seconds per pin by shard version and
  cook revision. A shard version whose newest cook is over 25 % slower than the median of the three
  before it flags (D6); a new shard version starts its own series and never flags.
- The first real read (4 s) listed all 27 pins, Mossgate's two versions included, and flagged one:
  open-plot-starfall-observatory 0.0.4 at 11.5 s against a median of 8.3 s. Pine Hollow's 1.33.0 and
  1.37.0 cooks took over 1,000 s before falling back to 14 s.
- The flag is an Alarm, not a row: `--receipt` writes `COOK-SLOWER` lines and a closing
  `COOK-SECONDS CHECKED`, which meta's scripts/alarms.mjs reads like billing-watch's run. The release
  train starts it detached right after its cook prefill, so each release reads its own cook.

## Results

- Hosted A/A noise: Sunscar 4.77 %, Driftwood 17.86 %, one digest each. The planted 1 ms read slower only
  4 of 10 on Driftwood: the same code swings 3.7 to 7.6 ms between adjacent hosted macOS runs. The
  v0.1.119 to v0.1.120 compare read no change with equal digests; the train read 27 of 27 cooks.
- EB17 recorded only the two save baselines from budgets run 47221077090; that run is red on other
  lanes' keys, which `record --run` would have laundered into the baselines.

## EB16 after D7

- Jake picked "2+3": the compare is a coarse tool, and its verdict judges the spread of the pair
  ratios. Both runs of a pair swing together on hosted macOS, so the ratio stays steady while run
  medians move 2x; the earlier runs, rescored this way, kept A/A at 10 of 10 no change.

## EB16 and EB19 closed

- Under paired noise the planted 1 ms read slower 10 of 10 on Driftwood and 9 of 10 on Sunscar;
  A/A stayed at no change 9 and 10 of 10. The smallest change caught 9 times in 10 is about 17 % and
  22 %. bench.yml queued every compare in one group, so two of four dispatches were replaced; it now
  keys the queue on the compare. EB19 closed on budgets run 47229856094: save keys ok.
