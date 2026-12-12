# Native worlds lend their fights the reads (HA18, lane nalati-fights)

Nalati's four fights (King, Titan, timed riders, elites) can't move to
`combat/encounters` rows while its world is native: w4-readers found that
`installRuntimeCreatures` built every declared encounter with no strike, tag,
page or mover reads and no world ports. A row with phase `moves` or a hazard
threw at install; a `persist` row kept nothing, because only the data cell
handed `keptEncounterPorts` to its fights.

The fix is the ordinary upload's wiring, moved over: the shard's strike rows,
the `world/tags` volumes and points, the `world/pages` page test. The world's
kept ports ride the install context (`encounters`), from `openCellWorld`
through `createNativeHeadlessResident` into both native plan kinds. A `mover`
arena stays refused by name: no native world lends a mover pose yet, and no
fight needs one.

No pin moves: every row these reads change used to throw. The test proves it
on the Dunes runtime-plan fixture: a hazard and a phase move threw before, now
the disc burns the player and the wounds land in the world's save.
