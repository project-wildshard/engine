# A brain-run encounter plays the King's room (HA18 step 4, king-full-4)

`installBrainEncounter` (`src/server/engine/ai/brainEncounter.ts`) is
the engine's host for a `combat/encounters` row with a `brain` and a
`floor`. It sits beside `PhaseEncounter`, not inside it, because the
King's live host answers the world differently: only the shield refuses
a hit, the contenders own deaths, and a step runs the boss, then the
floor, then the body's brain. It shares the engine's `BossBrain` and
`BossContenders`; `BossBounty` moved down from game to engine for it.

The proof (`test/brain-encounter-king.test.ts`) puts two hosts on the
King's real rows and room: one runs `installArenaRoom` as Nalati's room
does today, the other runs the brain encounter with the reference brain
(the law on the brain frame) and the room's floor as a `floor` row.
Every tick they take the same moves and blows and must read the same:
boss state, phase, every body and its memory, every player, the `ai`
stream, the floor heights, the door's history, every fight view and the
floor's wire. They do, through the intro, all three phases, rings, pour,
sweep, shield, adds, a bot falling and waiting by the open door, a wipe
back to armed, the replay to victory, and a save restored mid-fight on
both. It went green the first time it reached the fight, which is not a
proof by itself, so it was mutated: dropping the contenders' damage
scale turns it red at tick 48.

Left for later: the King's doors (`ArenaPortalLaw`, a portal program
per player) have no piece in the brain encounter yet; the compare runs
without a portal, as the arena room tests do. The
arena test (inside, plus the page's `maxZ`) and the door's waiting
test (the dromos) come in as ports, from the room's geometry; the
format's `arena` row should say them in step 5.

The test needs pinned products: in a `.worktrees/` checkout, copy
`out/nalati-grasslands` and `out/pine-hollow` (shard 0.0.13 / 0.0.25)
from a clone that has them.

## The doors

The room's doors came out of `installArenaRoom` into
`arenaRoomDoors.ts` (game): one portal law per player, the floor law
for a player inside, saved per player. The room steps them as before;
the arena room tests are unchanged and green. The brain encounter takes
them as a `doors` port (advance, snapshot, restore), stepped first in
the body's step as the room did. `floorRoomDoors` builds them over a
brain encounter's floor: the room's own ground for the volume and the
dromos, its sand copied from the floor each step, so the band past the
chamber's edge (where the bilinear sand bleeds) reads the same too.

The compare's third test starts both players at the door outside: the
portal walks them down, the fight runs to its third phase, a fall
reopens the door, and a save at tick 1500 restores the doors on both.
