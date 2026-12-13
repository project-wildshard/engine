# ship-146: the old door host goes (HA12)

Lane ship-146 (Claude), 2026-12-13.

Pine's `doors` switch went on in 0.0.33. Every cabin door is now a
winch door mover in `world/movers` (format 0.113's door mode), and
the engine's door host (18b51247f, in v0.1.146) runs it. The build no
longer writes `data/physics.generated.json`. `serverDoors.ts` was that
file's only reader: it read the door hinges and stood a door host per
zone. With the file gone, it returned false at once and did nothing.

So this deletes the host, its `net-doors` test, its package export,
its sides entry and the cellWorld call. A page's open doors still
seed the `door:<id>` flags through the cell's own flags
(`pageOpenDoors`), which the movers read.

This is lane cabin-doors' b9e2c32bd (rescued in `_rescue/`), rebased
onto main. That lane's own journal records the proof. There is no
failing test first: this deletes a reader whose input no pinned
product carries, so no test can fail before the delete and pass after.
The gate is Rule 11 instead: the doors-on Pine build is the pin and
the production head, and every served head replays with this tree.
