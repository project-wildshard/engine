# Benchmark the game itself: what is still missing

> Written by: Claude

> **State:** done, 2026-12-03. Approved by Jake 16:07 Cancún (D3 to D6, D7 at 18:15). Lane `opus-eb-build` built EB15 to
> EB19; archived. Moved here from meta `docs/plans-jake/parked/` on 2026-12-03 (single-repo work); rows tick here.
> Read against engine `c095c2fd1`.

## Why

Jake, 2026-11-10: "I need a POC draft plan for just the benchmarks in the engine. I don't think we have any benchmarks.
We should be writing benchmarks. There should be a benchmark written in Node for the MMO, for the client, also for the
template shard, with whatever mechanism we would write benchmarks. Headless Chromium for client-facing stuff. Once you
have benchmarks, then you can benchmark it in a loop with agents. But without benchmarks, you can't do anything."
The same day he parked it: "benchmarks for the game itself stays a draft, parked plan for now".

Jake, 2026-12-03 15:06 Cancún (asks 12-03 row 16): "have an opus subagent rewrite the engine becnhmarks plan based on
todays engine".

Since 11-10 most of the old plan got built by other plans: 239 engine commits on `origin/main` name a bench, fps,
budget or ratchet in their subject. This rewrite keeps only what is still missing.

## What exists today

Surveyed 2026-12-03, read only, engine `origin/main` `c095c2fd1`. Paths are under engine `src/scripts/` unless they
start with `.github/`, `budgets/` or `test/`.

| Old row | Now |
|---|---|
| EB1 runner core | narrowed to one Node runner: EB15 |
| EB2 `server.tick` POC | EB15 lifts `test/fixtures/netBots.ts` out of Vitest |
| EB3 `client.frame` POC | dropped: covered by `loading-flow/deskbench.mjs` |
| EB4 compare and noise | EB16, for server code only |
| EB5 tick scaling, workers | dropped: covered by `mmo-bots.mjs`, |
| | `cell-mem-bench.mjs` and `.github/workflows/box-load.yml` |
| EB6 `wire.codec` | dropped: shard-format `packages/wire/bench/` owns it |
| EB7 `server.snapshot` | EB17 |
| EB8 `server.crossing` | dropped: covered by `grid-crossing-ratchet.mjs`, |
| | `grid-crossing-nightly.mjs`, `wildshard_crossing_seconds` |
| EB9 `client.boot` | dropped: covered by `budgets/caps.json` `boot/*` |
| EB10 ride and crowd | dropped: covered by `memory/iphone/route-bench.mjs` |
| EB11 `client.worker` | dropped: `deskbench.mjs --profile` names the |
| | main-thread owners of each pose's frames |
| EB12 template cook, packs | packs dropped: `budgets/baselines.json` |
| | `download/phone/mossgate`; cook seconds: EB18 |
| EB13 nightly and trend | dropped: covered by `fps/nightly-mini.mjs` and |
| | `.github/workflows/driftwood-fps.yml` |
| EB14 agent loop | folded into EB16's how-to |

What that adds up to:

- **Client frames and boot are covered.** The Mac mini grades the Driftwood route every night at 02:17 Cancún
  (`fps/nightly-mini.mjs`, `fps/nightly.mjs`) and compares p95 with the last green night. `deskbench.mjs --ab` and
  `route-bench.mjs --ab` already interleave A and B so a busy machine's drift cancels, but only for runtime switches
  inside one build, never two commits.
- **Budgets hold the exact numbers.** `budgets/cli.mjs` (check, record, declare) judges `budgets/baselines.json`
  (247 keys: download, memory, ledger, render, js, boot) against `budgets/caps.json` in `.github/workflows/budgets.yml`.
  The template, Mossgate Hollow (`wildshard new` copies it; source in sharddev), has its download and render keys.
- **Server load is covered at scale, not per commit.** `box-load.yml` reads tick p95 on the staging box every night
  against a fixed 12 ms line; `mmo-bots.mjs replica --server-from <commit>` runs one commit's server; the old
  `net-bots` test still times 1,800 ticks (`test/fixtures/netBots.ts` `run()`) but asserts and forgets.
- **Truly missing:** a commit-to-commit compare with a measured noise floor for server code; any timing or size of the
  save snapshot; and a trend of cook seconds, which every cook already writes into its index (`CookIndex.seconds`,
  `src/cook/game/cookWorker.ts`) and only `cook-prefill.mjs` reads, to order its slots.

## Context a fresh executor needs

1. `test/fixtures/netBots.ts`: `resident()`, `run()`, and the `beforeAll` at its top that ties it to Vitest.
2. `mmo-bots.mjs` header, `--server-from`: how a commit's code is exported to `tmp/` and built there.
3. `src/shared/engine/sim/snapshot.ts` (`snapshotSimHostBytes`, `serializeSimSnapshot`, `decodeSimSnapshot`,
   `SIM_REGION_SNAPSHOT_CHAR_BUDGET`) and `src/server/engine/sim/restore.ts` (`restoreSimHost`).
4. `budgets/cli.mjs` header, `budgets/caps.json` `about`, `.github/workflows/budgets.yml`.
5. `cook-prefill.mjs` `lastSeconds()` and `CookIndex` in `src/cook/game/cookWorker.ts`.
6. `cpu-admission.mjs`; shard-format `packages/wire/bench/capture/benchmark-stats.ts` (a fixed policy to copy).

## Rows

| Row | Work | Done when | State |
|---|---|---|---|
| EB15 | Node tick runner and noise study | A/A noise, equal digests | done b8ce3bbbb |
| EB16 | Commit A/B compare for server code | planted 1 ms reads slower | done 4dd082cdf |
| EB17 | Save snapshot cost | budgets.yml judges `save/*` | done 8b0d5ffb4 |
| EB18 | Cook seconds trend | fixture test, one store read | done 68ac5e790 |
| EB19 | **Ship and verify end to end** | release tags compared, below | done v0.1.120 |

### EB15 Node tick runner and noise study

Move `resident()` and `run()` from `test/fixtures/netBots.ts` into a plain module the test re-exports, so the test
reads the same. `src/scripts/bench/tick.mjs <slug>` runs it in a fresh Node process per run: 300 warm and 1,800 timed
ticks, 32 bots, every sample kept, per-run p50, p95, p99 and mean, then a digest (sha256 of `snapshotSimHostBytes`) and
the total wire bytes. Across runs: the median of run medians and the noise, the relative MAD of run medians. It takes
one `cpu-admission` slot, refuses to time while the 1-minute load is over cores ÷ 4, and marks a run `disturbed` when
load crosses it. **Done when:** a `--smoke` case (60 ticks) passes on hosted CI; a 20-run A/A on `sunscar-dunes` and
`driftwood-isle` (and `mossgate` if `builtFolder` installs it) gives one noise figure per slug with every digest equal,
quoted in the commit body.

### EB16 Commit A/B compare for server code

`tick.mjs compare <shaA> <shaB> <slug>` exports both commits under `tmp/bench/` the way `--server-from` does, then runs
them ABBA, five pairs, under one admission. Verdict: **faster** or **slower** when the median pair ratio is past
`max(2 %, 3 × noise)` and 4 of 5 pairs agree, else **no change**; different digests read **not the same work**. The
noise is the spread of the pair ratios (D7), not of the run medians. Its
header says how a lane uses it: profile, change in a scratch commit, compare, keep only a faster verdict with the owning
tests green. It is a coarse tool (D7). **Done when:** unit tests pin the paired-noise verdict on fixture arrays; through
`bench.yml` on hosted macOS, on Driftwood and Sunscar, A against A reads no change at least 9 of 10, and a scratch commit
adding 1 ms of busy-wait per tick (never pushed) is run 10 times with its slower rate recorded, whatever it is; the
compare's header states the smallest change it reliably catches on hosted macOS per slug, measured from those runs. `bench.yml` runs on `workflow_dispatch` and on each engine release tag, comparing it
with the tag before (D3). Engine `AGENTS.md` names the compare as the way a lane proves a server speed-up; it is a
tool, not a push gate (D4).

### EB17 Save snapshot cost

A `save` scenario in the same runner: after the timed ticks, snapshot, serialize, decode and restore, timed apart, plus
the serialized length. The length is exact, so it goes to budgets as `save/<slug>/chars` with `hard: null` in
`budgets/caps.json`, a soft line only (D5); the times only through EB16's compare. **Done when:** a test proves the restored host's digest
equals the saved one; a `budgets.yml` run on main reads the `save/*` keys and `cli.mjs record` stored them.

### EB18 Cook seconds trend

`src/scripts/cook-seconds.mjs` lists every pin's cook indexes through `cook-prefill.mjs`'s store reader and prints
seconds per pin by shard version and cook revision. It flags a pin whose same shard version cooks over 25 % slower under
a newer cook revision than the median of its last three, as a session-brief alarm until a lane fixes it (D6), never a row. **Done when:** a test on
fixture indexes flags a slower revision and not a new shard version; one read of the staging store lists `mossgate`.

### EB19 Ship and verify end to end

After the engine release that carries EB15 to EB18: `tick.mjs compare` of that release tag against the one before gives
a verdict with equal digests on `driftwood-isle`; `budgets.yml` on main is green with `save/*`; `cook-seconds.mjs`
reads that release's staging cook and lists every pinned shard.

### Results (lane opus-eb-build, 2026-12-03)

- **EB15** (b8ce3bbbb; bench.yml run 47209635954, hosted macOS, 3 cores, 20 runs of 1,800 ticks): Sunscar median of run
  medians 3.784 ms, noise 4.77 %, one digest `8d16e82da811`; Driftwood 5.468 ms, noise 17.86 %, one digest `f2ef166f0313`.
  Mossgate can't run headless (its product has no `sim/runtime-plan` section), so the bench's slugs are Sunscar and
  Driftwood. Hosted macOS reads a 1-minute load of 37 to 40 on 3 cores with only the bench running (run 47205358424), so
  the load line is recorded there, not applied (dcf74c71d).
- **EB16** (dcf74c71d): A against A on Driftwood read no change 10 of 10 (run 47206551893). The planted 1 ms
  (`test/fixtures/bench/plant-1ms.patch`, applied in the runner, never pushed) read slower only 4 of 10 (run 47206568023):
  every pair pointed slower, but the same code's run medians swing 3.7 to 7.6 ms between adjacent runs on hosted macOS, so
  the 3 x noise line sat at 8 to 35 %. On Sunscar (noise 4.8 %, run 47223194430) it read slower 8 of 10; all 50 planted
  pairs pointed slower. Jake picked "2+3" (D7): a coarse tool, judged on the pair ratios' noise (4dd082cdf). Reruns at
  4dd082cdf, 10 compares each: Driftwood A/A no change 9 of 10 (47228843977), planted slower 10 of 10 (47235505856);
  Sunscar A/A no change 10 of 10 (47235651014), planted slower 9 of 10 (47235655614). The smallest change caught 9
  times in 10 is about 17 % on Driftwood and 22 % on Sunscar, stated in `tick.mjs`'s header. bench.yml now queues each
  distinct compare apart (f75e91c10): two of the first four reruns were replaced in one shared queue.
- **EB17** (8b0d5ffb4, red-main fix b5d4371e6): Sunscar saves 488,412 chars, Driftwood 7,437,078 (14 times
  `SIM_REGION_SNAPSHOT_CHAR_BUDGET`, a soft line only, D5). Hosted save times, Driftwood: snapshot 68 ms, serialize
  469 ms, decode 128 ms, restore 310 ms. Budgets run 47221077090 on main read both keys as new (`raised`), and
  `cli.mjs record` stored only them (that run is red on other lanes' ledger, render and boot keys, not recorded).
- **EB18** (68ac5e790): the first store read listed 27 of 27 pins (Mossgate 0.1.23 and 0.1.25) and flagged
  open-plot-starfall-observatory 0.0.4 (11.5 s against 8.3 s); meta alarms.mjs reads the receipts (meta 57daea23).
- **EB19** (v0.1.120, cut b5d4371e6): bench.yml on the tag (run 47223549405) compared v0.1.119 with v0.1.120 on Driftwood:
  no change, ratio 0.955, one digest `f2ef166f0313`. The train's cook-seconds read: `COOK-SECONDS CHECKED 27 of 27 pins,
  0 slower (v0.1.120)`. Budgets run 47229856094 on main (ci 47228051409) judged `save/sunscar-dunes/chars` 488,412 and
  `save/driftwood-isle/chars` 7,437,078 ok against their baselines. It is red only on other lanes' keys:
  `render/phone-low/*/far-reach` (1,415,144 triangles against 86,059, first at d6e141ce4) and Pine Hollow's hosted boot
  (23 to 52 % over, missing since before this plan); main-watch tracks both.

## Load on Jake's Mac

Timing verdicts run on GitHub-hosted macOS (D2): engine is public, so the runners are free and never load Jake's
MacBook (load 50 on 12-03) or the mini. EB16 adds `.github/workflows/bench.yml` (`workflow_dispatch`, `macos-latest`)
that runs a compare and posts the verdict in the job summary. Every row is Node and CPU only: no browser, no GPU. A
local run still takes one `cpu-admission` slot and refuses over the load line; EB18 only reads the store.

## Seams

- **Budgets tooling** (`budgets/cli.mjs`, `baselines.json`, `caps.json`, `budgets.yml`): EB17 adds `save/<slug>/chars`
  only, recorded with `cli.mjs record`. A hard cap is set only on Jake's word (Jake, 2026-11-18). Timings never enter
  `baselines.json`: a baseline plus 10 % is too coarse for noisy time, so EB16's interleaved compare judges them. Cook
  seconds stay out of budgets: they move with the box's concurrency.
- **`test/fixtures/netBots.ts`:** EB15 moves code out of it; `net-bots.test.ts` and `net-bots-driftwood.test.ts` keep
  their cases and asserts.
- **`mmo-bots.mjs`:** EB16 reuses its commit export; mmo-bots' own behaviour doesn't change.
- **`cook-prefill.mjs`:** EB18 reuses its reader; prefill's slot order and its tests stay as they are.
- **Untouched:** the fps nightly and `fps/*` caps, the grid-crossing ratchet, deskbench and route-bench, shard-format's
  wire bench. No new dependency.

## Verification

EB15 and EB16 drive the real `room.tick()` on pinned products with real `NetClient` bots over the real codec; equal
digests prove the same work, and the planted slowdown proves the compare can see 1 ms. EB17 is judged by `budgets.yml`
on hosted CI. EB18 by its fixture test and a real store read.

## Sync

- **Home:** every row is engine-only, so per meta `AGENTS.md` (single-repo work is planned in that repo) this plan lives
  in engine `docs/plans-jake/`; meta keeps a moved-stub at its old path.
- `MULTI-REPO-PLAN.md`: none, the saga is archived. `STATE.md`: none, generated. `docs/README.md`: none, no new theme.
  `AGENTS.md` agent section: none, no new rule.

## Decisions

- **D1** Keep EB18, the cook seconds trend (Jake, 2026-12-03 15:16 Cancún, picked "Keep EB18").
- **D2** Timing verdicts run on GitHub-hosted macOS CI, not the MacBook or the mini (Jake, 2026-12-03 15:19 Cancún,
  picked "GitHub macOS CI"; engine is public, so the minutes are free).

- **D3** `bench.yml` runs by hand and on every engine release tag against the one before (Jake, 16:07 Cancún, picked
  "Manual + every release").
- **D4** The A/B compare is an optional tool named in engine `AGENTS.md`, not a push gate (Jake, 16:07 Cancún, picked
  "Optional tool").
- **D5** `save/<slug>/chars` gets a soft line only, no hard cap (Jake, 16:07 Cancún, picked "Soft line only").
- **D6** A cook 25% slower under a newer cook revision is a session-brief alarm (Jake, 16:07 Cancún, picked
  "Session-brief alarm").
- **D7** EB16's compare is a coarse tool on hosted macOS, and its verdict judges the noise of the pair ratios, not of the
  run medians (Jake, 2026-12-03 about 18:15 Cancún, "2+3": picked "Accept as a coarse tool" and "Judge on paired noise";
  not the Mac mini). EB16 closes with its measured detection limit in the compare's header.

## Open decisions for Jake

None.