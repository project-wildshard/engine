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
