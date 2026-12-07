# WASM-HOST server rows, 12-06 (lane opus-wasm-server)

Meta plan `docs/plans-jake/2026-10-20-opus-wasm-host-PLAN.md`, row H21
reopened: the first reading missed p99 <= 1 ms (Pine 1.14, Nalati 6.5).

## Where a cell's tick goes

- `mmo-bots.mjs replica --cpu-prof` profiles the replica's server (main
  and each cell worker) and writes `.cpuprofile` files on exit.
- `src/scripts/cell-profile.mjs` splits a worker profile into guest Wasm,
  the script host's parts (host-port reads, observation fill, batch
  marshalling, reset copies, the meter), each native host family by
  folder, physics, the net, GC and the rest. A sample's weight is capped
  at twice the median gap: on the loaded MacBook a niced worker was off
  its core 20 s of 55 s, and V8 charges the gap to the current frame.
- `test/script-budget-profile.test.ts` is the in-process reading
  (`WS_SCRIPT_PROFILE=<pin>`, `WS_SCRIPT_PROFILE_OFF=1` for no sampler).

Nalati, capped, ms per tick: Rapier 5.05, wire 0.64, net 0.63,
population 0.63, riding 0.43, stealth 0.28; script about 0.85.

## The reading tells steady ticks

The reading now carries guest entries per tick (mean, p99) and the p99
over steady ticks only: a tick whose thread was on its core for 90% of
its wall time (`process.threadCpuUsage`, `threadCpu` in the cell host).
`/metrics` gets `stat="steady_p99"`.

## Cheaper calls

- v1 return requests rewind once: a module in its own memory (every
  server module, H24) is rewound before its next call, so only a
  shared page memory is rewound after one.
- v2 return projections copy each shape's written frame header and
  empty observation banks back in one go instead of writing them again.

Microbench per call (us), before -> after: riding 7.4 -> 7.1, elite
5.8 -> 4.3, boss 7.7 -> 6.6, weapons 19.4 -> 16.2, stealth 14.4 -> 14.2.
The rest of a weapons or stealth call is its frame capture
(own-descriptor reads, pinned by return-projection-template), about 40%.

## What is left over the bar

Nalati's p99 tick is the 10 Hz one where every seat's native hosts
project together (32 bots seat within a few ticks): weapons 0.23 ms,
stealth 0.20, riding 0.19, weather 0.13, boss 0.10, elite 0.08,
chapters 0.05 on the top 5% of ticks. Those hosts are HOST-AUDIT's
(HA9, HA17, HA18, HA19, the senses host); they are not rewritten here.

## Seats take turns (coordinator, after the first pass)

`seatCadenceStart` (scriptStagger.ts) gives each new seat of a per-seat
10 Hz host a starting cadence phase, round robin per host and name and
counted from the absolute tick, so seats that arrive together spread over
the six 60 Hz steps. Call timing only: riding's walk clock, the polearm
decision, stealth detection and the arena door start part-way through
their 100 ms instead of at 0; their logic and outputs are unchanged.

Nalati, calls per step after it: stealth and weapons 5,5,5,5,5,7; boss
5,5,5,5,6,10; weather 0,0,0,0,0,34. Guest entries on the p99 tick fell
from 160 to 142. Weather's 34 are one broadcast loop (`reachOthers`, one
projection per other listener on the decision tick) inside the weather
host, HOST-AUDIT HA9's: left as is.

## The stagger's red (engine run 47619638670)

Round-robin turns per host broke a resumed room: a seat the resumed room
started later took a different turn than in the live room, so
`net-chapters-continuation` saw the two diverge. A seat's turn is now the
FNV hash of its cadence and player id, against the absolute tick: a
function of those alone, the same in both rooms. Balance over 60 made-up
seats stays between 4 and 19 per step. `room-frame-bytes`' armed digest
hashes the seats' saved cadence clocks, which the stagger moves on
purpose; it is re-taken, and the wire and bodies digest holds.

No batching for the weather broadcast: its program and the carried
round's are v1, one signal per call and a rewind before each, so one
reset for 34 listeners is not safe until they are v2 with a group
declaration (H13's port, then H6b's group bank).

Ring 1 then refused the push: Nalati's step digest hashes the whole
snapshot, the seat's saved cadence clocks with it, and a hashed turn
starts that seat's clocks part-way (the round-robin turn happened to
give the one ring seat a start of 0). Re-recorded on the Mac
(d88ef4a32f7f5c7e, stable over two runs) and for linux-x64 too: every
Ring 1 row was equal across the two platforms. The other six zones
step the same.

## Numeric hosts on v2 (H13, opus-wasm-server)

- Every v0 numeric host already takes a v2 module through ScriptHost
  (numeric v2, d7f73db7d). `script-hosts-v2.test.ts` proves it host by
  host through the real classes: the script lane (across a save and
  restore), the composition (a v0 and a v2 role side by side), an item
  hook, the client script lane, a species brain (math query) and a
  mover kernel (sharddev's `ride`, ported line for line, through
  `createMoverHost`). Each matches its v0 twin call for call; only fuel
  differs, as each ABI meters its own way.
- A numeric v2 call that asked its declared parameters missed them on
  every call and stepped twice. NumericModuleV2 now answers them up
  front for an entity that asked before (through the host's query port,
  counted as v0 counted them): the ride kernel went from 10.1 to 4.2 us
  a call (v0 2.0). The rest is the whole-image rewind, which stays.
- H21 closed on main `f2373e9ad`: a 32-bot replica per pin reads
  Nalati's steady p99 at 0.41 to 0.61 ms and Pine's at 0.20 to 0.35 over
  fifteen 10 s windows (meta H21-PROFILE, closing section).
- shard-nalati's `qara.as`, its last ABI-v0 source, is ported to the
  numeric frame (shard `c53ee1e`). Nothing runs it now (the native elite
  core and the qaraCharge decision do), but the cutover wants no ABI-0
  source. `elite-charge.v0.as` and `.v2.as` are verbatim copies; the new
  test feeds each one's mode verb and slots back for 1,500 ticks through
  every mode and the effects match. The port reads parameters through
  the query at each use: a StaticArray copy made the compiler emit
  `memory.grow`, which v2 admission refuses.
- The deletion check (H13): `script-abi-census.test.ts` reads every
  pin's written sections and Wasm blobs and lists what still runs on
  ABI 0 or 1: a program row with no `v2` in any section (ports found a
  section writer that dropped one), a v1 `sim/scripts` or
  `actors/return-scripts` row, and any blob exporting `on_tick`. Today
  that is 33 lines over 10 pins, held exactly in KNOWN; ports delete
  lines as they re-pin, and an empty KNOWN means the deletion can land.
- v1 families on v2 (H13): every engine caller already has a v2 path.
  DecisionHost runs an abi '2.0' row through DecisionModuleV2 for
  sim/scripts, brain hooks and spawn scripts; ReturnProgram sends every
  request of a row with `v2` to ReturnProjectionV2 (its v1 bytes are
  only admitted as a witness). What had no v2 proof were ONE-FORMAT's
  later verbs: `decision-v2-verbs.test.ts` runs lockable, heal, pull,
  root, actorChannel and a brain hook (ability swap, hit tags, broken
  part) on abi '2.0' rows compiled by sharddev, with its v1 twins'
  assertions. The one v1-only seam left is the witness admission,
  which goes with the deletion.
- The decision harness on v2 (H13 test ports): `decisionGuest(body)`
  now compiles the same hand-written body over sharddev's ABI v2
  decision core (`guestSourceV2`: the same events/ev/emit/state/read
  helpers, the body run once per due binding), and `decisionWorld`'s
  row is abi '2.0'. The freeze tool gains `compileDecisionGuestV2`.
  Every harness test (verbs, hooks, channels, targets, adds, despawn,
  outputs, strike abilities) passes unchanged on v2 guests.
- More test ports to v2 guests: decision-simulation's raw guests are
  harness guests (the frozen SDK worker product now carries the v2
  guest in its v1 one's place, its sim budget grown by the difference);
  the boss-tell decision and scene are rebuilt as v2 guests in
  `fixtures/boss-tell/guests.ts` (the raw v1/v0 fixture bytes go); the
  compiled body-ops row is abi '2.0'; the return-program strike tests
  run the live riding module on v2. Two refusal texts are ABI-specific
  and now name the v2 refusal (a missing observation traps
  `unreachable`; a decision module without its section lacks the
  numeric lane's instrumentation).
- Fix forward: f320566d1 added the list helpers to every harness guest's
  source, which moved every frozen guest key, so the 11 harness test
  files lost their pins (the land's split run did not pick them). The
  helpers now join only a body that lists; the guests frozen with them
  are dropped. Also ported: whole-creature-wasm (a v2 numeric brain;
  the over-fuel brain is refused on its calls, not at admission, since
  v2 runs no init code), the v1 continuation import (the saved
  continuation is written out, not run), and the skitterer parity test
  (the v1 trace is pinned by its sha256, recorded before deletion).
- Numeric v0 test guests to v2: the v0-vs-v2 parity tests
  (script-numeric-ports, script-hosts-v2, script-director-v2) now pin
  what the v0 build made by the sha256 of its JSON, recorded on main
  before deletion, and run the v2 build only; the client-lane tests
  share two v2 guests (`fixtures/clientReadGuests.ts`); the state
  revision and lane-results guests are v2 numeric guests.
- regional-exact-restore and script-checkpoint-regression run v2
  numeric guests. Their memory assertions now read the v2 continuation
  (16 state slots, 128 bytes, no globals); ABI v2 admits no
  memory.grow, so the grown case is the same guest on two pages. The
  two virgin-memory lease tests exercise only the v0 instance lease
  and go with it on the deletion branch.
- Push gate: the split local run now also runs every test that imports
  a changed file under test/fixtures/, directly or through another
  fixture (`fixtureImporterTests` in push-path-edges.mjs). f320566d1's
  harness change picked none of its 11 importers, and main went red on
  run 47682958374. A harness change now selects its 15 importers.
- Fix forward, main red 47683923344: the elite-charge digest pinned on
  macOS differed on Linux CI. The host answers its Math queries with
  the platform's Math, which may differ in the last place. The answers
  are now rounded to 12 digits and every script-hosts-v2 digest reads
  numbers to 10 digits; the v0 digests were re-recorded that way.
- Witness-free return programs (for sdk 0.9.19, coordinator option B):
  a program with a v2 candidate, `bytes: ''` and a script naming the
  v2 module (`blobs/wasm/<v2 hash>.wasm`, script abi '1.0' or '2.0')
  is admitted with no ABI 1 witness: nothing looks for, lends or
  hash-checks one, and the v2 candidate admits its own module. A 2.0
  script that names anything else is refused. Programs with a witness
  run as before. test/return-program-witness-free.test.ts runs both
  shapes against their witnessed twins, on the page (lent and inline)
  and on the server.
- Batch 6: script-call-results and custom-brain-roster run v2 numeric
  guests (their raw v0 fixture modules go); the return-projection
  batch and ground tests run witness-free programs, ground's v1
  comparison pinned to the witness's recorded answers and reads;
  dedicated-bad-module lends the live riding v2 module. The v2 numeric
  call now reads its transaction's events once whether or not the
  caller keeps the result, as the v0 call did (script-call-results
  caught the difference).
- The frozen gameplay slice (Template rev 10, 26 test importers) ran
  three ABI v0 modules and one ABI 1 decision, so the deletion branch
  failed every test that loads it. Re-cut on ABI v2: door, item hook and
  idle from fixtures/numeric-ports (each pinned effect-for-effect to its
  v0 build), the Warden decision from its retired boss.as (sourceHash
  matches the row) through sharddev's v2 decision compiler; shard.json
  section hashes and file sizes follow. All 25 slice test files pass.
- Land refuses a shell on another Node major than `.node-version`
  (26, what CI runs). specimen-product-atlas failed here on nvm Node
  24 and passed on 26: a local read on the wrong runtime nearly became
  a main-red claim. `src/scripts/node-major.mjs`, checked in land, is
  tested in src/test/node-major.test.mjs.
- The two made-up marsh return programs (native-roster-returns,
  respawn-queue-returns) are witness-free v2 projections now, compiled
  from their export-more-guests.mjs sources; the v2 bytes ride inline.
  freeze-script-guest takes the witness-free compile sharddev d8709480
  ships (its script stands as the legacy row, the witness is empty).
- Pin fixtures read both pin shapes ahead of the re-pin: Driftwood
  returns (v2 candidate kept through the parse, v2 bytes inline, the
  pin's own return-scripts rows lent), Pine contracts (v2 inline; raw
  catalogue and loan from the pin), engine-lift inlineProgram keeps a
  witness-free program witness-free, the Pine offers test lends the
  pin's return-scripts rows, and the director test compares with the
  recorded v0 sizes. 78 importers pass on the current pins.
- Nalati fixtures read both pin shapes ahead of the re-pin: the riding
  witness is optional (the legacy taming replay and the shared-memory
  witness case skip without it), Titan inline programs stay
  witness-free, the night and weather programs keep their v2 candidate
  through the script-only parse, the weather fixture lends the pin's
  own return-scripts row, and the carried-quest test plays on the
  authored home and goals (a v2 guest bakes its params in). 64
  importers pass on the current pins and on a local Nalati 069cf8b
  candidate (3 skipped there: ABI 1-only cases).
- The last Driftwood, Pine and made-up return cases read both pin
  shapes: the perch preflight faults land on the inline v2 bytes of a
  witness-free program and lend the pin's own projection row (the v1
  params alias case skips there); the contract, salt-marsh and Titan
  memory refusals forge the v2 artifact or v2 bytes when the program
  is witness-free. 77 importers pass on main's pins and on local
  Nalati, Driftwood and Pine candidates; the deletion branch's rerun
  now fails only the re-pin and rebase cases.
- pin-local's local candidate (test/fixtures/pin-local-brasscap.tar.br)
  is rebuilt from sharddev 1b19113b, whose Brasscap seed now runs on
  ABI v2 (gate and sand ring as numeric v2 modules in sim/modules, the
  Wyrm as an abi 2.0 decision). The old seed's ABI 0 modules were what
  failed pin-local on the deletion branch. Regenerate it the way
  2026-11-26-format-upload-test-fixtures.md says, from that commit or
  later. pin-local passes on main and on plan/wasm-delete.
- 12-07: the first land of plan/wasm-delete stopped on check:paths.
  script-scenario-metrics fingerprinted the deleted decisionModule.ts,
  so every scenario host hash would read null. The fingerprint, the
  cell profile and the budget profile's guest entry now name
  decisionModuleV2.ts, the module DecisionHost runs. Old receipts read
  as stale, which is right: the host changed.
- 12-07: main went red on 46669905e (H18 over H13), three files.
  package-exports-source: package.json still exported the deleted
  ./script/decisionModule (H13); that export and its lint entries go.
  released-save-play: H18's resident installs the product's sim reads
  by default, and their `sim-read.*` adapters were not `joined`, so a
  released save without them failed the registration check. They are
  joined now, as rope decks and movers are: an old save resumes and
  the read starts empty. room-frame-bytes (armed) hashes every
  adapter's state; with the sim-read adapters left out it is the old
  b91cff29, so the wire and bodies hold. Re-taken as a8e4fa25.
