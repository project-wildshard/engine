# Engine's last old-layout paths (lane opus-dev-tools, meta DEV-TOOLS DT2c)

- `gen-api` looked for engine's package at `src/engine/`, gone since the lean layout, and skipped a
  missing package without a word, so the API docs listed only the pinned format package. Engine's
  package.json is the repo root's now; a missing package.json throws, and `test/gen-api.test.ts`
  proves both on a tiny tree. The docs gain 7649 engine exports from 1127 modules; the format index
  and the two contexts are byte-identical. `pnpm gen` never ran gen-api, so its output is unchanged.
- `gpu-perf/timing.sh` ran `scripts/*-gpu.mjs` rulers that no longer exist anywhere, so the
  nightly's `rulers-scorecard` step measured nothing and could only fail ("GPU ruler readings
  missing"). Both
  go, with the ruler budget, the progress `-gpu-` reader and the desktop projection they fed.
- `heavy-lane.py --watch-service` admitted only `e2e-watcher.mjs`, which J434 deleted with the
  Template 2 smoke. The option goes with its proof control, and docs/dev.md stops describing the
  watcher.
- Left: `loading-flow/sweep.sh` still calls `scripts/bake-entry-programs.mjs` and
  `scripts/telemetry-brief.mjs`, both gone; check-paths only reads `src/` and `test/` paths, so a
  bare `scripts/` path slips by. Reported to the lane rather than widened here.
