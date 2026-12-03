# 2026-12-03: dead code check:paths allowed (meta DEV-TOOLS DT2e)

- `app-build-pipeline.mjs` loses its shard-source branch: engine holds
  no `src/shards` since the lift, so it always reads products and checks
  the published mounts.
- `physics-native.mjs` no longer calls the moved
  `scripts/build-shardfiles.mjs`; the walk reads built products and
  refuses missing ones, as `--no-build` did.
- `check-model-sources.mjs` is deleted: no caller and no
  `scripts/blender/` in engine. Eight allowances leave
  `check-paths.allow.json`.
