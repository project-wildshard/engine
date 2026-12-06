# One bad module stops only itself (lane opus-wasm-h24, WASM-HOST H24, MMO audit M10)

- Two crash paths, each reproduced first in a one-worker, two-cell test: a v2 capture naming a
  retired actor (`Stale v2 input event subject`) was rethrown before the guest ran, and a return
  program's refusal (`Undeclared return observation`) reached its caller. Either went up through
  `room.tick()` to the worker's `failed`, which ends the process (Q77) and every cell with it.
- Owners now count a refusal around the guest as the module's strike: `SimBatchV2` takes its
  capture's throw as one (and `refuse` for an owner's own capture, which `OwnedSimBatchV2` uses for
  a native event naming a retired actor); `ReturnProgram` counts every refused request and is
  refused without its guest once three disable it. Three is `SCRIPT_STRIKES`, as v0/v1/v2 had.
- A return program's caller expects an answer, so it still throws, now a `ScriptFaultError`. The
  sim host catches only that kind, around each step callback, each body and each player's input
  and move, so the rest of the tick runs; the worker catches it around each cell's tick. Anything
  else still ends the process.
- W2: a server worker keeps each stateless return program in its own memory
  (`separateStatelessMemories`, set by `runCells`). The shared pool per page count stays the page's
  iOS fix. The test proves two cells' copies of one module hold two memories, and fails without it.
- Surprises: a v2 guest cannot write NaN (its compiler traps a non-finite store), so the fixture's
  invalid output is a negative count its owner refuses. A failed v2 guest is retried at once without
  its binding, so its tick still stages; only the third strike disables.
- Left: a caller that parses a channel the module never wrote (`v.parse(finite, undefined)`) throws
  a plain error, not the module's; `SpawnScript.advance`'s own checks (`Retired v2 actor identity`)
  run before its owner and still throw. Fuel is still the only bound per call (no wall clock).
