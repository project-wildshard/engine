# 2026-12-06 — the v0 and v1 deletion (WASM-HOST H13), on a branch

Written by opus-wasm-server. This branch (`plan/wasm-delete`) is prepared
ahead of the cutover and lands only once every pin is on ABI v2: the
census `test/script-abi-census.test.ts` on main must be empty first. The
ports lane lands it in its single cutover release (W16).

- ScriptHost installs only ABI v2 numeric modules. v0 instantiation, the
  fresh-memory lease (`prepareScriptMemoryLease` now only checks that each
  module is v2) and the v0 checkpoint restore are gone. A saved v0 memory
  restarts the port's 16 slots at zero (`restoreSlots`, W17).
- `decisionModule.ts` is deleted. DecisionHost runs abi '2.0' rows. A
  '1.0' row is admitted only under an external v2 runner: a spawn
  script whose v2 candidate runs in OwnedSimBatchV2 keeps its declaration
  for the scheduler and validation, but no module is built for it.
- ReturnProgram runs only rows with a v2 candidate. The v1 `bytes` beside
  a candidate and the ABI 1 `actors/return-scripts` rows (the witnesses)
  are no longer admitted or lent. Writers may keep emitting them until
  the format drops them; the engine ignores them.
- The shared stateless memory pool (`separateStatelessMemories`), a v1
  return idea, goes too.

## What still fails here, and why (vitest related, 2026-12-06)

On today's pins, 332 of 589 related test files fail: 731 tests. Every
failure read is one of the deletion's own refusals, never a crash:

- "Decision ABI 1 decision rows were deleted" (97): pinned `sim/scripts`
  rows and the harness's hand-written v1 guests.
- "ABI 0 script modules were deleted" (92): the v0 director, gate,
  sand and mover modules in pins, plus the v0 twins in the H13 tests.
- "Return program ... has no v2 candidate" (about 110), including
  "Invalid perch return": Pine, Driftwood and fixture programs.
- "Invalid script memory preparation" (2): a v0 chapter director.

What clears them:
1. Re-pin every zone on v2, until the census KNOWN list is empty. That
   clears the pin-booting files (dedicated, net, standalone, online,
   parity and the rest).
2. Port the tests built on v0/v1 guests (`decisionGuest`,
   `frozenLegacyGuest`, abi '1.0' rows): about 35 files. Each v0/v1
   twin comparison in the H13 tests (script-hosts-v2,
   script-numeric-ports, decision-v2-parity) loses its legacy half. The
   decision harness needs a v2 raw prelude or generated-binding guests.
   `decision-v2-verbs.test.ts` probes its registries with a v1 guest,
   so that probe needs a v2 guest.
3. W17 is proven by `dedicated-script-restart.test.ts` (a changed script
   contract restarts that script and seats the player) and by
   `restoreSlots` (a v0 checkpoint restarts its port's slots). Both must
   stay green once (1) and (2) are done.
- Dropped the two v0 instance-lease tests in script-virgin-memory (the v2 host leases no instance).
- Guest movers deleted: core retired the v0 mover kernels (sharddev
  74de3eae) and every shard's movers are native. `admitMovers` refuses a
  mover whose execution is not 'native'; the runtime, driver and
  composed host run native motion only and verify no mover modules
  (`verifiedMoverModules` and the lift-only transient modules go). The
  v2 mover-kernel test in script-hosts-v2 goes with the path. The v2
  checkpoint refusal keeps main's text, 'Invalid module checkpoint'.
