# Wave 2's Pine and Driftwood pins land, their tests follow (lane w2-ship-pd)

The w2-cut lane could not land Driftwood r19 and Pine r23: they turned about 20 test files red at the push gate,
tests pinned to the roster-era products. This lane uploaded the Wave 2 builds, Pine 0.0.24 (r25: the hare camp on its
own stream, quest views still off) and Driftwood 0.0.19 (r20: camps, views and eight Wave 2 switches), and lands their
pins with the tests moved onto what those products ship.

The pins: Pine r25's `shard-pin` branch fast-forwards; Driftwood r20's is squashed on top (a merge commit can't be
committed by pathspec). `staging.json` collided (a live snapshot), so `pins.ts refresh --channel staging` rewrote it
(27 heads).
