# gaps-2: the harness reads the engine's own handles

Lane gaps-2. The fight harness read Nalati's `debug.expose` rows
(`nalati.dressing` for the statues, `harness.shard.nalati-grasslands`
for the ride's interactables) and `probe.ts` merged
`harness.shard.<level>`. That blocked Nalati's `debug` switch and the
`debug.expose` delete. Now the engine stands two handles of its own with
no row: `harness.objects` (the runtime's objects, at the play phase) and
`harness.dressing` (the installed dressing, from `world.dressing`). The
harness reads those; the probe takes a zone's row while one is served,
else `harness.objects`. The delete branch drops the row path.
