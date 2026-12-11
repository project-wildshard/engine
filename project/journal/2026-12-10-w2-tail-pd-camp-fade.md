# A camp's return fades again (lane w2-tail-pd)

HA15 moved spawn rows onto camps, and one field didn't come across: `respawnWhen.fade`, the seconds a fallen body
fades once its return's conditions hold, before the new one stands (`dataRespawn.ts`: the wait is spent, the player is
away, then the fade runs; the body stands at its end if the conditions still hold; the save keeps it as `fades`).
Driftwood's practice crab returns 45 s after it dies, once no player is within 30 m, after a 1.5 s fade. On its camp
(r18 on) it stood 90 ticks early, and the return state its saves hold differed from the row it replaced.

The page never drew this fade: nothing on the client reads the return's `fades` (no corpse fade is driven by it), so
what a player sees is only when the crab stands again, 1.5 s later.

Format main gains `camps[].respawn.fade` (0 to 60 s, the row's bounds; shard-format 7690984f, unreleased). Here
`campSpawnRows` passes it on as the row's `respawnWhen.fade`, read off the row by `Reflect.get` as `standsAfter` is, so
it typechecks on 0.110 and reads on the next format. No pinned product writes it, so nothing moves until a zone
does. `test/creature-camps.test.ts`: the row carries the fade, and the body stands 90 ticks later than without it.

`campPort.ts` `uncampedCreatures` reads the fade back too. With it, r20's camps with the practice camp's fade set read
back to r16's 35 spawn rows exactly (scratch proof). In a room, the crab killed at tick 60 with the player 4 m off, who
walks 40 m away at tick 3060: r16 stands it at tick 3151, r20 with the camp fade at 3151, r20 as shipped at 3061.

The sdk's `spawnGroupCamps` (sharddev main) now writes a row's fade onto its camp, so Driftwood's own generator needs
no edit: from r16's rows it makes r20's eight camps, with `fade: 1.5` on the practice camp the only difference.
Driftwood's practice crab takes its fade when it upgrades to the Wave 3 sdk (format past 0.110, this engine), which
the Wave 3 format cut carries only if it is cut from a branch holding format main's 7690984f.
