# HOST-AUDIT engine lane 3, fourth session: the port plays tick for tick (2026-12-10)

Lane ha-engine3, HA15. ha-sdk built Pine's real camps port (its sdk's `spawnGroupCamps`, a shelter
band per deer, elk and boar camp, a `world/tags` point on every big tree) and found three things.

## The rain beat: the harness ran the wrong engine

ha-sdk's numbers (a struck deer 0.1 m in 3 s, the herd 15.8 m from home after) came from
`tmp/ha-sdk-camps/compare.mjs`. That file sits beside the scratch clone, not in it, so its bare
`@wildshard/sdk` import resolved up to the shard checkout's own `node_modules`: the released
v0.1.134 engine, whose camp shelter still steered (`setMotion` and `cancelAttack` every step). A
steered body can't flee and is dropped where it stands when the rain ends. The scratch clone's own
engine (ring3 2928a5568) has the goal shelter (d2b2cc2ef) and the same source as main.

Played on this engine, ha-sdk's own built product (the real port's camps and tree points, the band
added in memory) does what engine's test says: under the trees 0.7 to 2.6 m off a trunk, the struck
deer flees 7.2 m, home after. The camps the sdk writes and the test fixture's are byte-identical.

So the test was right and the harness was not. To keep it from drifting anyway: once the pinned
product is the port (it declares camps), `camp-port-pine-shelter` plays its own shardfile as shipped
and asserts the old program's numbers; until then it builds the port as before. Its "home after"
bar is now what the camp actually promises: every member comes inside the old 10 m home hold within
the minute. The old bar (mean under 8 m after 60 s) only passed on a lucky stream: once the
stream changed below, one deer reached home and wandered 14 m off again, which the old program
prevented with its 90 s home hold (the zone's own rule, now its WASM's).

## The walk and the fights: two causes, both fixed

Tracing every draw on the `ai` stream, tick by tick, from the same proof tape and walk:

1. **The rivals' adoption.** An elite's rivals are camp points the fight releases before the world
   starts (hidden, under the world). The layer hunt still adopted each at install, three draws
   apiece on the shared stream (timer, fleeUntil, callT), so every later draw shifted. The roster
   made them on call from its own stream. Now a camp body that is out of the world at install draws
   its memory from its own stream, seeded by its id (`StalkerBrain.adopt`'s `own`). A rival is the
   program's while it stands (scripted), so its brain doesn't think then anyway. The walk's first
   difference moved from tick 78 to none.
2. **Body order.** Pine's herd rows interleave (creature:158 and 160 in one herd, 159 in another),
   and a camp stands its points together, so 160 stepped before 159. That's enough for a sub-mm
   difference after the player first dies, and a blow 15 ticks late 1000 ticks on. Camp bodies now
   stand in their names' order, numbers as numbers (`Intl.Collator` numeric), never grouped by camp.
   No shipped shard declares a camp, so no save or fingerprint in the field moves.

Proof on ha-sdk's built product, old rows against the real port: the proof tape plus the
1200-tick walk identical every tick (164 bodies); standing 3 m off for 1500 ticks a deer, elk,
boar and bear herd and all four elites land the same blows on the same ticks (bear 75, blackpaw 65).
`camp-port-pine` now asserts the walk is exact and adds the bear and blackpaw fights blow for blow.

## Held: the reader for a shard's camp rows (needs the format pin)

Pine's shelter tuning (which tree, rain on 0.3 / off 0.05, the 90 s home hold, the 2.2 m trunk gap,
the herd centre, its saved state) is one zone's, so it goes in Pine's WASM, and a decision row had
nothing to say it with. shard-format main now has three additive ids (ABI 2 only): the read
`weatherChannel` (31), and the commands `camp.goal` (29: every body of a camp wanders to a goal; r 0
lets go) and `camp.centre` (30: the camp's group centre, where stragglers and returns go). A camp is
named in a row's `spawns` aliases, after every actor and group.

The engine half is written and proven against a linked format checkout, and held as
`tmp/ha-engine3/camp-goal-reader.patch` in this worktree until ha-engine pins a format that has the
ids: `campGoals.ts` (the goals, saved as `creatures.camp-goals` only where a row names a camp
command; the centre is the declared herd's, already saved), the commands and read in `decisions.ts`
and their argument checks in `DecisionHost`, and the hunt brain's wander goal reading a row's camp
goal before the camp shelter's. `test/camp-goals.test.ts` (two pinned v2 guests): a goal set, saved,
restored and let go; a centre on a camp with no group refused.
