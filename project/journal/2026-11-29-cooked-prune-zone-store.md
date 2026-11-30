# 2026-11-29 The cooked prune covers zone stores, and the reuse race is closed (CK5, CK6)

Meta CACHE-FRIENDLY-COOK-BUCKET (J545). With every cook of a zone sharing `shards/<slug>/common/`, a file outlives the index
that first wrote it, and a new cook finds most of its files already there. The prune was already global (it keeps what any
kept index names), so its `OWNED` pattern only had to learn the zone-store key; before that it never deleted one.

The race the layout makes common: a cook's `putImmutable` finds a reused file present (HEAD), the nightly prune sees no
index naming it and deletes it, then the cook writes an index that names a missing file. Two halves:

- The cook, after writing its index, HEADs every file again and puts back any that went (`publishCooked`).
- The prune, after deleting dead indexes and before deleting files, lists indexes again and spares every file an index
  written since its plan names (`pruneCookedStore`, `namedObjects`).

What is left is a window of seconds between that re-list and the deletes, on a daily job; the zone-table go-live check
HEADs every file of every index before a page goes live, so a hit there refuses the deploy instead of shipping a 404.

CK5 copies nothing: old cook versions keep their per-version keys. The proof runs production on 1.21.0 (old layout) and
staging on 1.22.0 (zone store), prunes, and both enter; production moves on and a rollback inside its seven days still
enters; past them the old cook goes. `cook-retention.proof.ts` now runs in the nightly cook-cache job; before this it ran
nowhere in CI.
