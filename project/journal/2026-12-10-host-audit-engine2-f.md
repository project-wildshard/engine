# HOST-AUDIT, second engine lane, sixth session (2026-12-10, lane ha-engine2)

HA16's Pine blockers, from the port map (meta `support/host-audit/HA16-PINE-PORT-MAP.md`): what a shard's own view
module and quest rows need before the forest zone can leave `page.life` and `quest.views`. Format halves go to
shard-format 0.105.0 (a sub-lane); these are the engine halves. Each reads its new field off the row, as `giverOf`
does, so it lands on the 0.101 pin and starts working the day a shard's rows carry the field.

## Secret parity

The hollow log was a projection the page asked every half second, mirrored on the server by `nativeSecret.ts`. A
region trigger with a `world.height` band already raises the same flag on the server (and the achievement counts
`secret:` flags already). What had no home was the line the player sees. A trigger now carries a `toast`, and the page
shows it the moment its player's flag rises, after the page has taken the server's book (its first mirror raises
every held flag at once, which would toast every old find on join).

## The pool's level

Nothing moved a `states` driver. Two small things:

- a state names a `when` (flags all, any, none); the driver moves itself to the last state whose `when` holds, else
  back to `start`. The flags are the clock's: the server's world flags, the page's player's (a shared body never
  follows one player's flags). Asked on every read, so a move starts at the first read after the flags change.
- a stream's live level can have its own driver (`drivers`), and a driven level wins over `setLiveWaterLevel`
  (machine-wide, so a stale value from another zone would otherwise flood the creek).

`liveLevel(name)` on a body and on `WaterBodies` names a level for the view lane.

## A posed draw and two attributes

A program's `draws` builds a posed library's instanced draw, adds it to the scene and lends it to its batches. A
batch may name two attributes; the lane's per-copy values are both attributes' components in order (the lane's bound
goes from 4 to 8), and `writeBatchValues` splits them. The forest's wildlife draw poses every copy through `aAnim`
and `aAnim2`, so one attribute was never enough.

## Value lends

Every entered page lends, with no owner row: `sky.night`, `combat.fighting`, `quest.flags.<flag>`,
`water.<level>`, `viewer.fx/fz/sprinting`, and the array `compendium.places` (x, z, radius, seen per placed entry).
They resolve when sampled, so a compendium or quest book that installs after the program is still read. The forest
page lends its wheels' speed as the cell `buildings.wheelSpeed`.

## Two corrections after the first land

- A driven level must load as it was. The old pool stood lowered at once on a page whose player had already opened the
  gate (`setLowered(flag, true)`); the first driver eased eight seconds from full on every load. Now the first read that
  knows its flags stands in the state they pick, and only later changes ease. A page's flags are unknown (not false)
  until its quests install, so an early swim read cannot settle it full.
- The forest's creek is not a `world/water` body: it is the ground rows' stream, built with the drawn clock
  (`declaredGround`, and the server's population environment). So the page's flags belong to the drawn clock itself
  (`setDrawnWaterFlags`, shared), which `pageWaterClock` reads too. The server's environment stream reads no flags and
  never moves, as before (the old pool was the page's alone).
