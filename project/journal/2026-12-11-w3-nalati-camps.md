# Camps keep the page's wildlife (lane nalati-walk; landed by lane camps-sky)

> Written by: Claude (agent), lane nalati-walk.

Nalati's `camps` switch is held (shard-nalati journal 2026-12-10-w2-ship-nalati): with camps the page skipped its
`population.wildlife` (HA15, 94c2fdf8f), and the riding, taming, elite and stealth entries, which borrow that wildlife
(`ridingPopulation`, `clientWildlifeState`), stopped phone WebKit at "Wildlife feature is not installed".

What they borrow is not a body the camps stand. A page's `PageWildlifeView` stands no pack, herd or mount ("each is a
row": `herds` and `mountables` are always empty); it lends the predators among the row bodies, `pageAir`'s wind, wet and
rider flag, the sheep crowds a shot scares and the foragers. None has a camp equivalent yet, and the server's
`population.environment` stops with camps either way.

So the smallest generic fix is the page keeping its wildlife when a shard declares camps: `clientPlan.ts` no longer
skips the install or the play publish. The bodies stay the camps'; `declarePageCreatures` loads their looks on
`animalsReady`, which fires before the wildlife's `animalsBuilt`, so the two never hold the same hook.
`test/camp-page-wildlife.test.ts` installs it for a camped page and a page of rows.

The other road, asked for in the brief (the entries read the declared creature path: a population lent by
`declarePageCreatures` with no herds or mounts, the hostile bodies as predators, `worldWind`, the water surfaces'
wet), is larger: stealth still needs `pageAir` entered with the wildlife file's grass groups and wet rows, so the crowds
and foragers would go with it. Jake's call which; this branch is the small one.

## Proven, then landed (lanes ports-pn and camps-sky, 2026-12-12)

Lane ports-pn proved it (shard-nalati journal, 21ac618): the unit test passes; on a local page Nalati's camps build enters
in 10 s (main stops at "Wildlife feature is not installed"); camps off against on are tick-equal over the walk and
pack fight (3240 ticks), ride, taming, stealth and old saves (13736) and the elite (41500). Lane camps-sky rebased it on
main 765c22ae9 with no conflict, ran the test file and the typecheck, and landed it with main-push. Nalati turns `camps`
on for its next upload (meta HOST-AUDIT Z-NALATI.md).
