# WASM-HOST core lane (opus-wasm-core): H0, H2b, H7, H25, H8

## H0: the boundary bench, read

- The calibration's Wasm part (`src/client/engine/calibrate/wasm.ts`) now has its own page,
  `calibration/wasm.html`, driven by `src/scripts/wasm-bench.ts` on headless Chromium, headless
  WebKit or the booted Simulator's Safari (it posts its reading back, so Safari needs no driver).
  The full calibration needs the GPU sweep and a two-minute preheat for numbers H0 does not use.
- It reads the installed pins (`out/<slug>`), not the catalogue: every v1 decision module and,
  new, every v2 module with its admitted lane. Views time `ws_view`; projections time the real
  `ReturnProjectionV2.project` over the shipped row, on the signals that answer an empty frame.
- Surprise: seven of eleven v1 decision modules trap on the bench's synthetic tick (the ONE-FORMAT
  boss decisions need their actor rows), and two of five Nalati projections answer no signal on
  an empty frame. The readings say so per row rather than invent inputs.
- The readings and the decision rules are in meta `docs/plans-jake/support/wasm-host/`.

## H2b: precharge over-billing, read on real inputs

v2 charges a whole acyclic region on entry, so an early exit pays for
code it never ran. A counting build of each shipped v2 module (same
charges, plus counters for instructions run and charges run) is swapped
in under the engine's own hosts: a 3600-tick cell per v2 pin for the
sim and projection modules, and 120-150 s of headless Chromium play
per zone for the views. Over 2x on the hot path: the Nalati mounts
projection (p99 4.18), titan (2.50), admission (2.35) and three views
(14.15, 6.83, 2.01), plus the Nine Dragon view (2.81). An exact per-run
split re-bills every module at 1.00-1.02 but runs ~100 charges per
1,000 instructions against ~3 today, each charge 10 instructions: about
twice the work. So the fix (H2c) is not the full split; it refunds on
taken early exits or splits only big arms.

## H12 first pass: docs as built

HOST-BAR.md's AssemblyScript row still capped shard scripts at 10 Hz,
event-driven; W9 lets the sim lane run at 10 or 30 Hz and views per
frame, so the row says that. dedicated.md gains what a cell runs of a
shard's scripts: where, how often, with what fuel, what sleep does and
what is saved. The final pass follows the cutover, H7, H25 and H8.

## H7: script saves as declared state, old script state restarts

A v2 sim binding already saves only declared state (slots, timers, RNG,
pending events, staged commands, its input inbox and query ring): the
module rewinds its whole image before every call, so its memory is never
state. A new test in spawn-script-v2-queries proves it through the sim
snapshot the in-page server saves, and that another world restores it
with no guest call.

W17 (old script state restarts, no migration) was not true for a seat:
a book part an older chapter script wrote threw "Incompatible director
snapshot" and the room refused the player. Now a lane that sees another
contract throws ScriptStateMismatchError, the quest book restarts that
one part from its declared start (begin(), the start a fresh lane runs)
and seats the player with the rest of their doc. Any other refusal still
refuses. Before: a Driftwood seat's chapter part is 65,510 characters of
JSON a few ticks in, almost all of it the v0 director's memory
checkpoint; the declared-columns after waits on H13's director port.

## H25: the wake event (W27)

- A cell's `world.slept {seconds}` now reaches decision and spawn
  scripts: `DecisionHost.wake` queues `[20, 0, seconds, 0, 0, 0]` for
  each live binding that subscribes `wake`; `OwnedSimBatchV2.wake` puts
  one kind-20 event per binding in the v2 inbox, stamped at the tick it
  woke, dropped (never thrown) when the bank is full.
- Opt-in, because sharddev's v1 glue ends its switch in `unreachable()`:
  a kind nobody subscribed would trap an old guest.
- Timers, tick and rng do not move; the script decides its catch-up.
- The page grid freezes unoccupied regions and emits no `world.slept`,
  so a page-run region hears no wake: page sims never sleep a cell.
- shard-format 7c80da5 names `wake: 20`; the engine matches the name
  until it takes that format, and a test pins the number.

## H2c: longest-path prices (reading)

- shard-format 2fd0b96 prices each v2 region at its longest path, not
  every instruction it holds; admission takes any charge at least that.
- `test/fixtures/v2Path.ts` mirrors it until engine takes that format;
  `wasm-fuel-ratio --costs=path` (cell and page) re-bills each shipped
  module with it, and `test/wasm-v2-count.test.ts` checks it counts the
  same instructions, never under-bills and never bills past regions.
- Longest paths alone left two Nalati views at 12.6x and 6.2x: loops
  of many `if` arms a frame skips. shard-format 3823bf1 lets a split
  point (an arm, after a `br_if`, a join) carry its own charge, and
  sharddev splits where the own path reaches its lane's floor: 136 for
  views (7aef411; 128 left Nine's view at 2.2x today's charges), 512 for sims and projections. Lower floors (64) put charges
  per 1,000 instructions past twice today's; no splits left the views
  over 2x. `v2LaneCosts` in the fixture applies that.
- Read 2026-12-06, p99 ratio (charges/1k): cell projections 1.09-1.51
  (2.5-5.2, today 2.3-4.4); views 1.01-1.60 (12-41, today 12-41, one
  at 25.6 vs 14.2). No module under-bills.

## H8: the decision row is the sim row (engine part)

- Coordinator's ruling (2026-12-06): H8 builds on the decision row as
  the shard-owned sim row, 10 Hz by default, 30 Hz only with a written
  reason (W9), with input edges in its v2 frame.
- DecisionHost steps every row at 10 Hz and a `tick: 30` row (abi 2.0,
  with `tickReason`, on a host that owns its clock) also on the fast
  ticks between; the binding row's divisor word says 2 or 6.
- An `inputs` row gets the seat and edge banks (format a4479cc; engine
  mirrors the wider frame until it takes format 0.85). The decisions
  owner seats each active binding with up to 8 seats nearest its body,
  the nearest first as the player handle, and queues their edges from
  the commands the room stepped; edges wake the row, wait at most until
  its next call, drop with a seat that leaves, and are never saved.

## H14: the page's script time per frame (2026-12-06)

- W12 reads total script time per displayed frame on the iOS Simulator:
  sim, view, marshalling and the renderer adapter. The clock already
  counted guest entries; a view program's whole frame (samples, guest,
  landed channels) and a decision's whole call and commit now count too,
  each booked to its module's id as a tag.
- `ScriptSamples` keeps a thread's time per frame or tick with each
  tag's share. The page records its per frame once a bench first
  calls `window.__scriptFrames` (no URL switch); the in-page server
  records its per tick and answers a harness ask
  (`scriptTicks`), so no format schema changes.
- `src/scripts/script-frames-sim.mjs` enters a shard, warms up five
  minutes, drains both every 30 s, and lines ticks up with the frames
  they ended in. `--group` reads a subset of modules: the demo's ring A
  is the 20-binding bar, both rings the 40 stress case.

## H7: the player doc's chapter part (2026-12-06)

- The last part waited on the Driftwood director's ABI v2 port (ports'
  `7975ad625`). `test/player-doc-director-v2.test.ts` runs Driftwood's
  room with its shipped v0 director, then with the v2 port swapped into
  its product, and reads a seat's chapter part from the book and the
  doc. Raw: 136,976 characters with v0 (its guest memory checkpoint),
  5,797 with v2. Stored (compressed): 2,758 to 1,848.
- The v2 part keeps the port's four f64 state slots in one 128-byte
  state row, not guest memory, and a doc saved with it seats again with
  the same slots and no restart. The shipped Driftwood moves to it with
  H13's cutover.

## H10, H11: the frame split beside the W12 reading (2026-12-06)

- W25 has H14's phone profile decide the Rapier batch wrapper (H10)
  and the SIMD animation sampler (H11). The script meter alone cannot:
  the page drain now also sums frameCost's update buckets and subs over
  the same frames (physics is the page's Rapier steps, the animals'
  pose sub their animation sampling), and `script-frames-sim.mjs`
  reports them as ms per frame. It stays off while the fps panel or the
  perf lap owns frameCost's recorder.

## The fatal card names causes (2026-12-06)

- H14's Nalati run on the iOS Simulator (an isolated `--shard` preview)
  stopped on "Crowd rig failed" with no reason. `describeError` now
  appends an error's cause chain, so the card and its report read:
  the phone tier's `sheep.phone.rigged.glb` answered 404. The preview
  serves only hashed rigs (`sheep.phone.rigged.t512-*.glb`); next, find
  why `crowdRig`'s phone twin misses the tier table there.

## The bench enters as frame-floor does (2026-12-06)

- With the cause chain, the Simulator's "Crowd rig failed" read as the
  phone tier's `sheep.phone.rigged.glb` answering 404: the iOS
  Simulator vetoes KTX2 (its zeroed sRGB ASTC / ETC2 mips), so the page
  loads images, and that twin is not in the image tables of this
  preview. A phone samples ASTC and loads KTX2, so frame-floor's
  Simulator runs pin `textures: ktx2` and skip the probe (G386). The
  W12 bench now does the same: on a local preview it writes a one-cell
  helper copy of the entry page with those harness pins and enters
  through it (`--dist` names the folder behind an isolated
  preview-server). The image-mode 404 is a finding for the coordinator.

## H8 proved on the demo's combo (2026-12-06)

- `test/decision-combo-cells.test.ts` runs shard-script-demo's
  ring-a.as (fixture copy, 6e35006) as an abi 2.0 inputs row on four
  dummies, frozen from sharddev's real v2 build. It opens the world
  twice through `openCellWorld`: as a dedicated room (whole solids, no
  page) and as the in-page server. Three aimed attacks count the combo
  0, 1, 2, 3 and the dummy flees; both hosts give the same positions
  and public fields on every one of 120 ticks.
- The row writes only on its 10 Hz ticks (every sixth step), and its
  saved state is H7's declared columns (heading, combo, idle, flee per
  dummy), never guest memory.
- The dummies' combo field is not in `mem`: an owned actor's public
  fields live in the decision owner's continuation; the test reads
  them there.

## H12 second pass: dedicated.md (2026-12-06)

- "What a cell runs of a shard's scripts" now says what landed since
  the first pass: H8's 30 Hz rows, H21's hashed module ordinal and
  hashed seat turns, H20's seats and edges, H24's strikes and
  containment, the per-cell script metric, and H7's slot-only book
  parts. The final pass follows H13.

## H18 engine part: sim reads (2026-12-06)

- Nalati's creature heights and the Titan's pose ran as view modules
  on the server (slotHeights.ts, headlessArenaPose.ts), which W18
  forbids: whatever the sim reads runs on the server as sim work.
- `game/shardfile/simReads.ts` is the generic owner HOST-AUDIT asked
  for: a stateless v2 project module per species (a request per body,
  writing its yOffset) or per lent slot (writing its cells), at 10 Hz
  or 30 Hz with a reason, staggered by its hashed id. Carries are
  named columns it saves; a refusal is a strike, three disable it.
- It installs on both cell paths: the data simulation, and a native
  world through a new `first` hook that runs before the native plan,
  so the slot and arena owners the plan installs know what is covered
  and skip their view module (the Nalati test failed without it).
- Rows come from the product until engine takes the format release
  that lists `sim/reads` (shard-format c060609..823b6b0, H13's
  cutover release); the engine checks the same names meanwhile.
- Fixtures: two real sharddev v2 project builds (sink, ease); their
  fields and channels are declared sorted, as a projection row must.

## H18: Nalati's own sim reads (2026-12-06, later)

- shard-nalati gains balbalHeights.as (10 Hz per balbal: yOffset, a
  carried time dead) and titanPose.as (30 Hz at the arena frame slot,
  with a reason: the eased pose feeds the fight's next decisions),
  each the height or pose half of the view module the server ran.
- Engine fixtures compile those sources with sharddev; tests check
  them against the view modules' math (rise, floor, sink after 0.9 s;
  the pose's ease and the aim's cells) and boot the Nalati pin with
  them: the server admits neither view module.
- The test caught the arena lender naming its cells by short name;
  it lends them by ARENA_VIEW's ids now, as the page's slot does.
