# engine: the laws and what enforces them

> Written by: Claude

**State:** live, 2026-12-02 (meta DEV-TOOLS DT2). One entry per law: its enforcer and what runs it without anyone
asking. A law with no automatic caller is not a law: delete it or give it a caller, and edit this page.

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

## Retired

- **The graph law** (`check-graph.mjs`, `lint/layer-edges.json`): it sorted files into
  `src/{engine,game,sdk,sharddev,commons}/`, folders the lean layout removed, so it counted nothing. Retired by meta
  DEV-TOOLS D4 (Jake, 2026-12-02); the side law covers the sides.
- **`sim-in-runtime.mjs`**, the shard sim-in-runtime count: it scanned `src/shards/`, which engine no longer
  holds, and lost its only caller with the graph law.
