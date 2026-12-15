# HA19 quest spots, the engine half (lane pine-ship)

The quest composition read its places from a zone's spots file. Format 0.116
(`plan/ha19-spots`) puts them in the quest table as `spots`, each a role at a
`world/tags` point by id. Here the host reads them when its row says `placed`:
`questSpotPlaces` resolves each point and spells the old file's object, keys in
canonical order and the points' own numbers, so the composition below it does
not change at all. The unit test holds it key for key against a file shaped
as the zone's build wrote it.

The decision contract drops the table's `spots` as it drops `placeGuides`:
where things stand is not executable state, and a zone turning the switch on
must not change its contract hash (saves would read as a different world).

The format half (92c53e54) shipped in shard-format 0.116.0, which main
already pins, so this needs no patch. Nothing here runs until a zone's row
says `placed`; Pine's `quests` switch stays off.
