# HOST-AUDIT engine readers, tenth session (2026-12-10, lane ha-engine)

Started at 03:58 UTC on 9aff52cf2, its full `ci` queued. The window
opens at 13:00 for v0.1.135; until 12:00 this session builds.

## HA18: `persist` keeps a fight between restarts

- `persist` (format 0.98: `wounds`, `place`) was admitted and read by
  nothing, and no production cell passed `ports.encounters`, so every
  fight's record was the stub that keeps nothing.
- A data cell now lends its fights the world's save
  (`keptEncounters.ts`, the room's `options.saves` under the cell's
  instance). Only a row that declares `persist` is lent a record; any
  other keeps nothing, as before, so no shipped fight changes.
- The save is a new key, `shard/encounters` v1 (in the lock): by
  encounter id, the record (beaten, reward taken, wins) and the parts
  the row names: `wounds` (health share and phase) and `place` (the
  body's spot, yaw and the world stamp). The boss continuation and its
  `checkpointSchema` are untouched, so old snapshots still restore.
- HA29's rules: a record no row keeps any more is dropped at the next
  write; a place taken under another world stamp is not restored; a
  restore from a continuation reads nothing kept (the continuation
  holds the fight).
- The fight looks at what it keeps once a second and writes only on a
  change. Wounds come back on a waiting fight as its checkpoint (the
  phase, health held to that phase's threshold), so a fresh world's
  boss waits hurt where the last one left it. A beaten fight keeps no
  wounds; a spawned boss out of the world keeps no place.
- Known: a kept place is set back without an open-ground check (a
  creature has no `settle`; it is placed as the leash's return does).
- Proof: `test/encounter-persist.test.ts`, the fight's own round trip
  and a data cell reopened on the same save.
