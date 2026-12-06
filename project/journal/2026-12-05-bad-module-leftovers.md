# 2026-12-05: the last two throw paths (WASM-HOST H24b)

> Written by: Claude (opus-wasm-h24). State: landed with this commit.

H24 left two ways a script module could still throw a plain error into
a cell's tick, where the worker ends and takes the process with it
(Q77). Both are now `ScriptFaultError` strikes on the owning module:
three, then disabled.

- A caller reading a channel the module never wrote. `ReturnProgram`
  gets `need(values, channel)`: a missing or non-finite channel is the
  module's refusal, counted like any other, and a disabled module is
  refused before its guest runs. The strict reads in the riding
  population, the native manager's speed, visibility and hearing, and
  the group delay now go through it. Save-restore `accept` checks still
  throw: a bad save is not a tick.
- `SpawnScript.advance`'s "Retired v2 actor identity". An actor its v2
  module holds that has left the roster is the module's strike:
  `OwnedSimBatchV2.refuse(tick, error)` counts it through the batch's
  own refusal and disables the bindings on the third.

Fuel stays the only bound on a call (W2); no wall-clock limit.

Proof: `test/script-module-strikes.test.ts` (unit, both paths) and
`test/dedicated-bad-module.test.ts`, whose cell A now also runs both;
the other cell ticks on, the worker never says `failed`. Both new
fixtures fail on the old code (a plain "Retired v2 actor identity";
the old `v.parse` caller ends the worker).
