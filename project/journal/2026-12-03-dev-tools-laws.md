# Every law has a caller

> Written by: Claude (lane opus-dev-tools, meta DEV-TOOLS DT2b)

DT2's helper found three checks that only ran by hand, all drifted red.
Each now has a caller or a line in `docs/laws.md`'s Retired list.

- `check-sim-players.mjs`: its 3 rises were the lean layout's, not new
  code. Its test pattern `src/<x>/test/` missed `src/test/`, and
  `src/scripts/determinism/runtime.ts` sat outside the program before
  f928fdae2. Tests and `src/scripts/` are out of scope again; it reads
  0 and runs as `check:sim-players` in the push gate and `ci-static.sh`.
  The committed census phase now fires on any path under the four sides,
  not only `src/<side>/(engine|game|host)/`.
- `test:checks` and `ci-checks.mjs`: nothing ran them. Retired, with
  `test/ci-fail-fast.test.ts` and the four Python cases that drove the
  runner.
- `check-paths.mjs`: 149 problems, now 0, wired as `check:paths`.
  Deleted-file entries left `test-folders.json` (47), `.oxlintrc.json`
  (36) and the allow-list (16). Real fixes: `release-production.mjs`
  checked pointers at `src/scripts/production-pointers.mjs`, which
  lives in `server-release/` (its pointersMatch step always read
  false); `browser-imports.mjs` and `chunk-param-guard.mjs` named
  paths that no longer exist; `generated-source.mjs` skips
  `src/scripts/` tooling records, outside src before the move. The rest
  (generated boot tables, proof fixtures, probes) got reasoned entries.
  `local-gate-scenarios.test.ts` carries its own two scenario rows now
  that `test/scripts/` is empty.
- `gen-api --check`: retired, the J505 default. The surface reads
  engine at `src/engine/`, gone since the lean layout, so its 1529
  undocumented exports are all the pinned format package's. Wiring it
  back means pointing it at engine's own exports and documenting first.
