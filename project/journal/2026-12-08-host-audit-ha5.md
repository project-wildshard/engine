# HOST-AUDIT HA5: engine renames and moves

Lane `ha-engine`, meta plan `docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md` row HA5
(SILLY-LIST S57–S61). One commit per move.

## Zone mockups (S60)

The ten JPEGs under `src/client/engine/explore/img/mockups/` had no
reader in engine, and each is byte-identical to a file its shard
already tracks (`shard-nalati` `src/explore/compare/`,
`shard-nine-dragon` `src/explore/`). So this is a plain delete;
nothing to hand to a shard repo.
