# 2026-11-30 Pages enter placed slugs from wildshard-cooked only

Meta RETIRE-PACKS-BUCKET RP4 (J555). A page learned a shard placed after its build two ways: with a zone table, from its
index in `wildshard-cooked` (`cookedZones.ts`, keyed by the table's cook and the placement's shard version); with none, from
the packs bucket's `index/<build>/<hash>.json` and `loose/<hash>/` (`placedContent()`, at `packsOriginForRelease`).

Every release page bakes a zone table (PV16), so the second way served only pages with no cook to key by. It is gone:
`placedContent.ts` keeps only the install step, `releaseAddress.ts` names no packs origin, and a page with no zone table (the
dev server, a test build) enters no placed slug. Default taken for Jake: that is the reversible choice; a dev page that
wants one can bake a table.

The connection doctor's packs row read the server book and a part from the packs origin when a release named no cook. It
now checks only the cooked road and a room's versioned part (PV25), and a release with no cook fails the row: rooms read
the cooked store only after RP5.

Tests: `placed-content.test.ts` now serves the cooked layout (index at the table's cook, objects under `shards/<slug>/`),
refuses another cook, shard version, upload, validator or an object outside the zone, and enters none with no table;
`connection-doctor.test.ts` serves the cooked origin for every case; `rooms-ahead.test.ts` reads a 404 through
`cookedZone`. The packs guard lost three entries.
