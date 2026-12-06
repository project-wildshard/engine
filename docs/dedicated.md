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

> WASM-HOST H12, second pass 2026-12-06 (H7, H8, H20, H21, H24, H25 as
> landed); the final pass follows H13's cutover.

A dedicated cell (`cellHost.ts` → `dedicatedRoom.ts` → `openWorld.ts`)
and the page's in-page server worker (`gridServer.ts`) open the same
world through `openCellWorld`, so every script that feeds the sim runs
in server code. Only view programs and `.page` return projections run
on the page; their outputs never reach the sim.

- **Rate.** One 60 Hz clock per worker steps each awake cell in turn.
  Decision rows run every sixth tick (10 Hz); an abi '2.0' row may run
  every second tick (30 Hz) with its written `tickReason` (WASM-HOST
  H8, Jake's W9). A v2 sim module declares a divisor of 6 or 2 and runs
  on ticks where `tick % divisor == ordinal % divisor`; the ordinal is
  its declared identity hashed (`scriptOrdinalV2`, H21), so modules
  spread over ticks and a cell and the in-page server give a module the
  same ticks. Per-seat 10 Hz projections (riding, polearm, stealth,
  doors) start each seat on its own hashed turn of the six steps
  (`seatCadenceStart`), so seats that arrive together do not all
  project on one step.
- **Seats and input.** A decision row with `inputs: true` (or a v2
  server script) sees up to eight seats of its cell, nearest first, the
  nearest as its target, and their input edges from the commands the
  room stepped: presses, hold starts and ends, and attacks with their
  aim. Each edge is stamped by receipt and by its claimed tick within a
  six-tick window; a seat that leaves drops its pending edges
  (`scriptSeatsV2.ts`, H20 and H8).
- **Fuel.** Every call carries fuel; v1 decisions get 400,000 a call and
  2,000,000 a tick, v2 modules their declared fuel. Running out refuses
  the call, never the cell (WASM-HOST H24). A v2 module precharges each
  region (its body, each loop body) on entry; from the cutover a region
  costs its longest path, not every instruction it holds (H2c).
- **Faults.** A refusal around a guest (a refused capture, a native
  event naming a retired actor, a refused return request, a channel its
  module never wrote) is a strike on that module; three disable it
  (`SCRIPT_STRIKES`). Such a refusal is a `ScriptFaultError`: the sim
  host contains it around each step, body and player, and the worker
  around each cell, so one bad module stops only itself; any other
  throw still ends the process (H24, H24b).
- **Budget.** Each cell's reading and `/metrics` carry its script time
  per tick (`wildshard_cell_script_seconds`: mean, p99, max and
  steady_p99 over ticks that stayed on their core, H21).
- **Sleep.** A cell with nobody in it takes no ticks, so script timers
  stop; on the next seat the cell emits `world.slept` with the seconds
  slept, which native respawns, refills and bosses use. A decision or
  sim script that subscribes `wake` hears it too, once, as event 20 with
  the seconds; its timers count sim ticks and it decides its own
  catch-up (WASM-HOST H25).
- **Saves.** The dedicated server saves no world state (C7): a process
  restart, a release or a new upload restarts every cell-owned script.
  A v2 sim binding saves declared columns, never guest memory, and a
  saved script from an older contract restarts from its declared start
  (`ScriptStateMismatchError`, WASM-HOST H7).
  Each seat's player doc holds its book, whose parts carry each chapter
  lane's checkpoint; a v2 lane's part is its declared state slots (the
  Driftwood director's: 136,976 characters to 5,797, H7). The in-page
  server alone saves its region (`grid/durability.ts`).
