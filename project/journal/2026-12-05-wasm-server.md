# WASM-HOST server rows (lane opus-wasm-server)

Meta plan `docs/plans-jake/2026-10-20-opus-wasm-host-PLAN.md`, rows H20, H21,
H22, H23, H17, H19.

## H20: up to 8 seats and their input edges (W28)

- `src/server/engine/script/scriptSeatsV2.ts`: the 8 nearest seats and the
  input action catalogue (jump 1, dodge 2, hover 3, lock 4, sprint 5,
  crouch 6, heavy 7, secondary 8, attack 9). Presses give phase 1; holds a
  press when they start and a release (2) when they end; attack carries its
  aim's world x, z. The ids are a contract.
- The claimed tick is the NetCommand's `viewTick` widened against the
  receipt; outside the 6-tick window, or absent (held copies, tapes), the
  edge stamps at its receipt. The stamp is refused, never the input.
- `OwnedSimBatchV2` takes its seats each tick (`seats`) and their edges
  (`input`). A module with no edge bank hears none; a full bank drops the
  newest; a seat that leaves loses its pending edges. Restores drop edges:
  they never outlive a session.
- `SpawnScript`: the nearest seat keeps `DECISION_PLAYER_HANDLE` and the
  frame's point, so one seat reads exactly as before; other seats keep a
  handle from 0x7ffffffe down while they stay seen. The installer passes
  the room's raw commands (`SimHost.tickInput`).
- No production server install hands a spawn script its v2 owners yet
  (`nativeAssemblyHosts.ts` passes none), so no pin's server output moves;
  H13's ports turn it on.
- v1 decisions and group steps keep one player: v1 is deleted by H13, and
  group steps read the target through their columns.

## H21: the server script budget (W26)

- Stagger: a v2 owned module runs on `tick % divisor == ordinal % divisor`,
  the ordinal an FNV-1a hash of its declared identity (`scriptStagger.ts`),
  never load order, so a cell and the in-page server agree. The borrowed
  `DecisionHost` takes `externalPhase` so its calls and tick events move
  with it. v1 decisions keep phase 0 until H13 deletes them.
- Meter: `scriptClock.ts` counts wall time inside every guest entry (v0
  calls, v1 invoke and rewind, v2 run with its reset and checks, views),
  nested entries once. `cellHost` takes it around each cell's tick; the
  reading carries `scriptMs` {mean, p99, max} per awake cell, and
  `/metrics` `wildshard_cell_script_seconds{cell,stat}`.
- H20 and H21 share one commit: the stagger lives in the same owner edits.

## H22: decision cues and channels reach pages

A v1 decision's `cue` and global `channel` only landed in
`publication()`, which only the bake reads, so a page on a cell never
heard either. Both now go out as view calls through `sayFightView`:
`decision.cue:<id>` with where its actor stood, and a standing
`decision.channel:<id>` so a late joiner hears the last value. No new
wire field. No pin page presents either yet (no pin emits `cue`, and
Driftwood's one `channel` user runs in its keeper bake), so the page
side is the NetClient hearing it; the table of every output's path is
in shard-format `docs/SCRIPT-ABI.md`. I first hooked the cue director
on the page, then backed it out: its rows are `cue.*` ids, a decision
names `audio.cues` ids.

The H21 clock test spun the wall clock and went red on a loaded CI
runner (engine run 47603772020); it now steps a mocked clock.

## H23: the script parity guard

`test/script-parity.test.ts` boots every pin as a cell does
(`openCellWorld`, whole solids, no page) with a census armed:
`scriptCensus.ts` hashes each guest module a script owner instantiates
(v0 host, v1 decision, v2 sim, project and view), a no-op unless a test
arms it. Four rules read the census against the product's script rows
and the page collider record, each with a made-up fixture that goes red.
What the boot does not reach is listed: two rows whose owner binds them
on a spawn (the roaming king, the Qara captain), and Nalati's two view
modules the server still runs (H18) plus `practice.course`, a cosmetic
sim row only the page runs (H13). SS7's side check now also runs in
`prepareNativeRuntime`, so a cell refuses a wrong-side product before
its runtime plan reads a row.

## H17: the headless sim proof

A v2 module is stateless between calls: each entry rewinds to its
initialized image, so one call is named by the module, its init, the
IO frame the host wrote and the call's arguments. `scriptTrace.ts`
records exactly that in `ScriptModuleV2` (a no-op unless armed), with
SHA-256 of the whole memory before and after each entry and the fuel
left; `scriptTraceReplay.ts` replays it from the admitted bytes alone,
self-contained so vite can bundle it for a WebKit page. A cell worker
arms it under `SCRIPT_TRACE=<dir>`, which only `mmo-bots.mjs replica
--script-trace` sets. `test/script-trace-replay.test.ts` records two
seats on Nalati in a dedicated room and replays in Node and headless
WebKit; `WS_SCRIPT_TRACE` replays a replica's files instead.
`test/sim-inputs.test.ts` is W13's check: no sim-lane host, nothing it
imports and no file that calls it reads a wall clock, `Math.random`,
frame or display state, the device or the page, or imports a renderer,
camera, tier, settings or Debug module.

The replica had stopped booting: main's rooms read only the cooked
store at the release's cook (RP5), and `mmo-bots.mjs` wrote the
replica's release without it. It now carries the cook.
