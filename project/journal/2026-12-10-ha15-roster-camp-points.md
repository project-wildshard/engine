# HA15: a native roster adopts its camps' points (lane w2-nalati, fifth session)

A shard whose native roster (`riding.roster`) adopts its declared placements by id could not gather those rows into
camps: the boot failed with "Missing or repeated declared boot spawn creature:0", because the roster read only
`creatures.spawns`, never the bodies the camps stand. The fourth session blamed the old ride host; it was the roster.

Three generic pieces, no field:

- `declaredBootSpawns` reads `campedShard(shard)`, so a camp's point with the row's id is a placement like the row was.
  A camp body's `group` (its camp's id) is allowed; a row in any other group still refuses.
- The ordinary creature host drops the camp points the roster adopted (a camp left with none stands nothing there), as it
  dropped the adopted rows, so no body stands twice.
- `withSectionPopulation` adds no population family for a camps shard whose own plan names `riding.roster`: that roster
  stands the population, and the family would stand its elites and spawn scripts a second time.

Test `test/roster-camp-points.test.ts`. On the zone (Nalati, switch `camps`: three camps, a wolf pack of 5 and horse herds
of 15 and 9, three saddled rows left): numbers in shard-nalati's journal 2026-12-10-ha15-camps-all-switches.
