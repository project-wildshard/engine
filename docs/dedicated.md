# Dedicated server

E7 uses `src/server/host/dedicated` for the WebSocket gateway, cell
workers, PostgreSQL player saves and signed release admission.
`src/client/host/online` connects the page to that world. Shared release
rows live in `src/shared/host/releaseRows.ts`.

Build with `node src/scripts/build-server.mjs --build <id> --out <directory>`.
Add `--tar <archive>` to emit a release bundle. The directory contains
`main.mjs`, `cellWorker.mjs`, `rapier.wasm` and SQL migrations. A signed
release names the build, channel, shards and bundle hash. Its save epoch
must be at least 1: epoch 0 belongs to the pre-engine saves (Jake, 2026-11-07).

Every seated player has their own `PlayerStore`. The PlayerDoc carries
inventory, purse, gear, quest progress and creature reward profiles.
Reward keys are schema-validated on admission. A room binds reward
identity to its verified seat, and clears the binding when either an
added player leaves or the retained lead seat is emptied.

The door claims each player's Name with a four-digit tag before it
seats them (`saves/names.ts`, MMO-PLAN MP2.4), so everyone reads
`Name#1234`; a Name with a listed word reads as Guest. A `room` chat
line is the world's: its cell cleans and flood-checks it, and the door
relays it to every other awake cell (MP4.1). Proximity stays in its cell.

`test/dedicated-*.test.ts` exercises the gateway, rooms, saves and
release boundary. `src/scripts/room-deploy.mjs` is a local proof: two bots,
a rejected hash, restart onto the retained release, a valid bundle
change, telemetry and a reported worker crash. It requires two bundles,
a pack origin, its own work directory, the bundled deploy bot and a
local PostgreSQL URL. It opens only loopback listeners.

The `scripts/online-*-proof.mjs` tools preserve E7-PHONES's manual
browser and phone proofs. They require built pages and booted devices.
Their presence does not establish physical-phone or VPS proof. The
scripts under `src/scripts/vps` are operational inputs for a later sitting;
porting them does not deploy anything.

Jake owns the [VPS setup and private backup steps](vps-setup.md).
The private `wildshard-backups` bucket and its scoped S3 token must be
created before claiming an offsite backup. No source change creates them.
E7 retains the current wire format; wire v1 (Jake, 2026-11-08) is separate.


## What a cell runs of a shard's scripts

> WASM-HOST H12, third pass 2026-12-06: written as the ABI v2 end state.
> A sentence marked *Until H13:* goes at the cutover, and the final pass
> deletes only those. The full contract is shard-format
> `docs/SCRIPT-ABI.md`.

A dedicated cell (`cellHost.ts` → `dedicatedRoom.ts` → `openWorld.ts`)
and the page's in-page server worker (`gridServer.ts`) open the same
world through `openCellWorld`, so every script that feeds the sim runs
in server code. Every module is ABI v2 and runs in one lane: `sim`
(decision rows, numeric modules, spawn scripts) and `project` (return
projections, group steps, sim reads) run here; `view` runs only on the
page, as do `.page` return projections, and their outputs never reach
the sim. *Until H13:* ABI 0 and 1 modules still run beside v2 on the
same hosts, until the cutover deletes them (W5, W16).

- **Rate.** One 60 Hz clock per worker steps each awake cell in turn and
  drops its backlog after 3 late steps. A sim module runs every sixth
  tick (10 Hz), or every second tick (30 Hz) for a row with its written
  `tickReason` (WASM-HOST H8, Jake's W9), on ticks where
  `tick % divisor == ordinal % divisor`; the ordinal is its declared
  identity hashed (`scriptOrdinalV2`, H21), so modules spread over the
  six ticks and a cell and the in-page server give a module the same
  ticks. Per-seat 10 Hz projections (riding, polearm, stealth, the arena
  door) start each new seat on its own hashed turn of the six steps
  (`seatCadenceStart`), so seats that arrive together do not all project
  on one step; only when the call happens moves, never its rate.
- **Seats and input.** A decision row with `inputs: true`, and every
  owned sim batch, sees up to eight seats of its cell, nearest first,
  the nearest as its target, and their input edges from the commands the
  room stepped: presses, hold starts and ends, and attacks with their
  aim. Each edge is stamped with its claimed tick inside a six-tick
  window, else with its receipt; a seat that leaves drops its pending
  edges (`scriptSeatsV2.ts`, H20 and H8). Quotas stay per module and per
  cell, never per seat.
- **Reads and rounds.** A guest never calls out of Wasm. A read or query
  the frame cannot answer is a miss: the host answers it from its own
  port and steps the call again from the rewound image, up to 16 rounds
  for a decision row, 8 for a numeric module or a projection's ground
  height. A decision call's rounds share its one budget: each runs on
  what the earlier ones left, the tick is charged their sum, and a call
  whose rounds use it all fails.
- **Batching.** A return projection that declares `batch` answers many
  independent requests in one call, one reset and one crossing:
  `ReturnProgram.prepareBatch` (the chapter round in
  `quest/serverChapters.ts`, the weather broadcast in
  `weather/reactions.ts`).
- **Sim reads.** What the sim reads of a body or a slot (a body's
  `yOffset`, a fight slot's cells) runs here as a `sim/reads` project
  module at the sim rate, its carries saved as named columns
  (`game/shardfile/simReads.ts`, H18). The server admits no view module.
  *Until H13:* `boss/slotHeights.ts` and `boss/headlessArenaPose.ts`
  still run Nalati's creature and Titan view modules here, until
  Nalati's sim reads ship with the cutover's release.
- **Fuel.** Every call carries fuel: a decision row 400,000 a call and
  2,000,000 a tick, a spawn script or a numeric module 2,000,000 a call
  and 8,000,000 a tick, a projection 400,000 a call, a view, group step
  or owned batch its declared fuel. A module precharges each block (its
  body, each loop body) on entry at the block's longest path, not every
  instruction it holds (H2c). Running out refuses the call, never the
  cell. *Until H13:* sharddev still charges each block its whole
  instruction count; the cutover's recompile adopts the H2c prices.
- **Faults.** A trap, running out of fuel, or a refusal around a guest
  (a refused capture, a native event naming a retired actor, a refused
  return request, a channel its module never wrote) is a strike on that
  module; three disable it (`SCRIPT_STRIKES`). A refusal around a guest
  is a `ScriptFaultError`: the sim host contains it around each step,
  body and player, and the worker around each cell, so one bad module
  stops only itself; any other throw still ends the process (H24, H24b).
- **Budget.** Jake's bar (W26): p99 ≤ 1 ms of script time per cell per
  60 Hz tick with 32 seats in it, modules staggered. Each awake cell's
  reading and `/metrics` carry its script time
  (`wildshard_cell_script_seconds`: mean, p99, max and steady_p99 over
  ticks that stayed on their core, H21). On `f2373e9ad` with 32 bots per
  pin, Nalati's steady p99 is 0.41 to 0.61 ms, Pine's 0.20 to 0.35 ms,
  and every other pin is under the bar (meta
  `docs/plans-jake/support/wasm-host/H21-PROFILE-2026-12-06.md`).
- **Checks.** `test/script-parity.test.ts` boots every pin as a cell
  does with a module census armed (`scriptCensus.ts`) and fails when a
  sim row has no server owner, a server owner admits a view module, a
  view program moves something a player stands on, or a gameplay `.page`
  projection has no `.native` twin (H23); the load path also refuses a
  script on the wrong side (`scriptSidesAtLoad.ts`).
  `test/script-abi-census.test.ts` fails on any pin's module that is not
  ABI 2 (H13). *Until H13:* its `KNOWN` list names each pin's remaining
  ABI 0 and 1 lines; ports delete theirs as they re-pin.
- **Sleep.** A cell with nobody in it takes no ticks, so script timers
  stop; on the next seat the cell emits `world.slept` with the seconds
  slept, which native respawns, refills and bosses use. A sim script
  that subscribes `wake` hears it too, once, as event 20 with the
  seconds; its timers count sim ticks and it decides its own catch-up
  (WASM-HOST H25).
- **Saves.** The dedicated server saves no world state (C7): a process
  restart, a release or a new upload restarts every cell-owned script
  from its declared start. A sim binding saves declared columns, never
  guest memory, and a saved script from an older contract restarts from
  its declared start (`ScriptStateMismatchError`, WASM-HOST H7, W17).
  Each seat's player doc holds its book, whose parts carry each chapter
  lane's declared state slots (the Driftwood director's: 136,976
  characters to 5,797, H7). The in-page server alone saves its region
  (`grid/durability.ts`).
