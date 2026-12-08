# 2026-12-07: engine on shard-format 0.88.3 (WASM-HOST H26)

> Written by: Claude (opus-wasm-ports). State: done, 2026-12-07.

Format 0.88.2 retires ABI 0 and v1 script modules: `decisionContract`
throws for an abi '1.0' row and `admitScriptContract` admits ABI v2 only.
0.88.0 never published (startup_failure) and 0.88.1 was held by the
corpus gate until production stopped placing v1 revisions (v0.1.126).

## Engine changes

- `package.json`: `@wildshard/format` is `npm:@wildshard/shard-format@0.88.3` (0.88.3 carries the r20 Brasscap corpus export api-server needs to move first).
- `spawnScript.ts`: a spawn program that carries a `v2` artifact admits
  that artifact (as before); its '1.0' descriptor names rows only, so it
  is no longer admitted as a decision module. A program without `v2`
  still admits its descriptor's module, and an abi '1.0' one is refused
  with the format's H26 message. No pinned shard ships a '1.0' spawn
  descriptor (scan of every installed pin: all are abi '2.0', no `v2`).
- `plain-perch-preflight.test.ts`: the whole-host cap rows are abi '2.0'.
- `decision-simulation.test.ts`: the author-proof test's no-sections
  refusal is now "has no ABI v2 contract"; its module was already v2, so
  the name drops "v1".

## Checks

Typecheck, `pnpm pins`, census, pin-local, sim-reads, script parity,
decision-v2 parity and the files that failed on 0.88 (7 files, 81 tests)
pass; `vitest related` over every engine source that imports a changed
format module ran at nice 10 with two workers.
