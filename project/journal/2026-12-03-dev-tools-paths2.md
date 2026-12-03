# check:paths reads every repo path (lane opus-dev-tools, meta DEV-TOOLS DT2d)

- `check-paths.mjs` judged only `src/` and `test/` strings, so `loading-flow/sweep.sh` kept calling
  `scripts/bake-entry-programs.mjs` and `scripts/telemetry-brief.mjs` unseen. A repo path is now
  one under any top-level folder on disk, or one the lean move removed (`scripts/`, `kit/`,
  `patches/`). To keep false positives down: only `src/` and `test/` take a `./` prefix
  (`./budgets/x.mjs` is a module import), a string with a space is a message, scratch and outputs
  (tmp, out, dist, node_modules) and the home-named `.claude`/`.codex` are not judged, and a
  missing path `.gitignore` covers is a build output (one `git check-ignore --stdin` call, asked
  as file and folder). Still under a second (0.8 s).
- It found 106 lines; 58 after the module-import, message and ignore rules. Fixed: sweep.sh's two
  dead steps (the tools went to sharddev and leftover; the report still reads their logs if
  dropped in), `.oxlintrc.json`'s dead `scripts/bake/**` override and three dead ignore patterns
  (`precommit*` points at src/scripts), committed-fast-checks' docs step that could never run,
  agent-time's read of an archived Simulator queue, json-declarations' dead sign-atlas pathspec,
  check-paths' own dead skip. The rest are allowances with reasons: meta's own paths, proofs'
  temp trees, sharddev-run modules, old-revision registry keys and fallbacks, storage pins.
- Allowed but really dead, for a follow-up: app-build-pipeline's shardSource branch (engine holds
  no src/shards), check-model-sources (no scripts/blender, no caller), physics-native's build step
  (build-shardfiles moved to sharddev).
- gpu-perf nightly: it measures only a commit with a green `gpu-gate` status, and nothing sets
  one: no gpu-gate workflow in engine's history, `gpu-gate/status.mjs` uncalled, the launchd job
  installed nowhere (last report 2026-10-03), and it reads shards engine no longer holds. Retired
  in docs/laws.md with gpu-gate/; report.mjs stays for sim-memory.
