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
