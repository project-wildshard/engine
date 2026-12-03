# engine: the laws and what enforces them

> Written by: Claude

**State:** live, 2026-12-03 (meta DEV-TOOLS DT2, DT2b, DT2d). One entry per law: its enforcer and what runs it
without anyone asking. A law with no automatic caller is not a law: delete it or give it a caller, and edit this page.

## The side law

`src/client` never imports `src/server` and the other way round; `src/shared` imports neither; `src/cook` never
imports `src/client`; no DOM or renderer in shared, server or cook. Three grains, one rule:

- **Per file:** lint rule `wildshard/engine-sides` (`lint/engine-sides.mjs`, on in `.oxlintrc.json`). Caller:
  `lint:game`, the push gate's lint step.
- **Whole tree, by folder:** `src/scripts/check-sides.mjs`. Caller: `check:sides`, in the push gate and
  `src/scripts/ci-static.sh`.
- **Whole tree, by tag, counts only fall:** `src/scripts/check-engine-sides.mjs` (`lint/engine-sides.json`,
  `lint/engine-side-edges.json`). Caller: `check:sides`, the same two.

## Other laws with a caller

- **Wire freeze** (a wire change is a lock diff): `check:wire`. Callers: the push gate, `ci-static.sh`.
- **Save freeze** (a save change is a `v`, a migration and a pin): `check:saves`. Callers: the push gate,
  `ci-static.sh`.
- **No zone in a URL:** `src/scripts/chunk-param-guard.mjs`. Caller: `lint:game`, the push gate's lint step.
- **Cook inputs are recorded:** `src/scripts/cookVersion.ts`. Callers: the push gate, hosted `ci`.
- **The packs bucket stays retired:** `src/scripts/packs-retired.ts`. Caller: the push gate, on every push.
- **One player is not the room** (no new read of a one-player SimHost member or `leadPlayer` call in the four
  sides; counts only fall): `src/scripts/check-sim-players.mjs` (`lint/sim-players.json`, all 0). Tests and
  `src/scripts/` are out of scope, as before the lean layout. Caller: `check:sim-players`, in the push gate and
  `ci-static.sh`.
- **Tooling names real paths** (every repo path in tooling and every `import.meta.glob` exists, or has a reasoned
  entry in `src/scripts/check-paths.allow.json`; a repo path is one under a top-level folder of today's tree or one the
  lean move removed, `scripts/`, `kit/` and `patches/`, and a missing one `.gitignore` covers is a build output, meta
  DEV-TOOLS DT2d): `src/scripts/check-paths.mjs`. Caller: `check:paths`, in the push gate and `ci-static.sh`.

## Retired

- **The graph law** (`check-graph.mjs`, `lint/layer-edges.json`): it sorted files into
  `src/{engine,game,sdk,sharddev,commons}/`, folders the lean layout removed, so it counted nothing. Retired by meta
  DEV-TOOLS D4 (Jake, 2026-12-02); the side law covers the sides.
- **`test:checks` and `src/scripts/ci-checks.mjs`**, push CI's parallel runner of the census checks: no workflow or hook
  ran it. Its two checks run in `check:sides` and `check:sim-players` (meta DEV-TOOLS DT2b).
- **The API doc ceiling** (`gen-api.mjs --check`, `lint/api-undocumented.json`, AG21): no caller, and 1529 exports
  without a doc line against a ceiling of 1044, all of them the pinned `@wildshard/format` package's: the surface read
  engine at `src/engine/`, which the lean layout removed. Retired by the reversible default (J505, meta DEV-TOOLS
  DT2b). Since DT2c the docs read engine's root `package.json` exports (3128 without a doc line, engine and format
  together); wiring a ceiling back means documenting that gap first, never raising the ceiling.
- **The gpu-perf nightly and its `gpu-gate` status** (`src/scripts/gpu-perf/nightly.mjs`, `nightly.sh`,
  `install.sh` and its launchd plist; `src/scripts/gpu-gate/`): the nightly measured only a commit with a green
  `gpu-gate` status, and nothing in engine sets one. No `gpu-gate` workflow exists in engine's history (it was
  singleplayer's), `gpu-gate/status.mjs` had no caller, the launchd job is installed on no Mac (its last report is from
  2026-10-03), and the nightly reads shards from the tree, which engine no longer holds. Retired by the reversible
  default (J505, meta DEV-TOOLS DT2d); `gpu-perf/report.mjs` stays for `sim-memory.mjs`. Bringing it back means a
  workflow or hook that posts `gpu-gate` and a shard source to measure.
- **`sim-in-runtime.mjs`**, the shard sim-in-runtime count: it scanned `src/shards/`, which engine no longer
  holds, and lost its only caller with the graph law.
