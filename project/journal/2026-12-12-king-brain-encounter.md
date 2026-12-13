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

## The law in AssemblyScript (step 5a, king-full-5)

`test/fixtures/encounter-brain/goldenKing.as` is the King's law as the
module Nalati will ship (`behaviour/goldenKing.as`): the reference
brain translated line for line, the King's numbers written in, the
arena's origin a projection param. `test/helpers/goldenKingModule.ts`
compiles it with sharddev's real compiler (pinned) and both compares
now run it in place of the reference program. All green the first time
it ran whole: the 36000 ticks, the checkpoint resume, both mid-fight
saves, the portal. A one-number mutation (the ranged armour 0.5 to
0.51) turns the law compare red at step 255.

What the v2 frame taught, for the next module: it allocates nothing
(a `StaticArray` pulls in `memory.fill`, which admission refuses), so
tables are `memory.data` behind small unmanaged views; reading a field
the frame does not carry traps (the body's fields and marks come only
while there is a body), so the module asks `present` first; and the
realm must run the sim's portable Math, or AssemblyScript's twins of
`atan2` and friends are an ulp off the old law's native ones. The
compares now install it, as every server realm does.

## The program stands from the brain and the module row (king-full-5)

A product's `actors/return-scripts` rows are module rows (id, module,
lane, pages, ioBytes), not script rows with names, and 0.113's check
read names, so it refused every real brain. Format (plan branch
918c7ce5) now checks the named row is a v2 project module whose I/O
bytes are the brain's frame layout (`brainFrame`). The engine side is
`brainProgramRow(brain, moduleRow)`: it builds the script and v2
candidate from the frame alone, with generated aliases (`field0`, not
`f0`: `f`/`c`/`s` are reserved by scriptIdentifier). Both compares
now run the King's module through it and stay tick-equal; the format
pnpm patch is refreshed to carry the new check.

## The room entry runs the brain (step 5c, king-full-5)

`installArenaEntry` now has two fights behind one face
(`ArenaEntryFight`: boss, party, bounty, inside, locked, and the
fight's script, body and adds). With `ports.brain` it runs
`installBrainEncounter` with the room's own pieces: the page's strikes,
damage tag, reward and respawn, the chamber test, the dromos as the
waiting place, a per-player portal over the brain's floor
(`floorRoomDoors`), `bossLedger(step)` and the standing looks. The body's
contact pose rides the brain encounter's save now (a `poses` port), as
it rode the room's.

The product seam is `arenaEntryBrain(product, input)`: the
`combat/encounters` row named as the room's definition, with `brain`
and `floor`, plus the return-scripts module row its brain names; the
`boss.arena` host passes it on. Nalati ships no such row yet, so
`arena-entry-brain.test.ts` fakes only that lookup and runs two room
worlds of the built product, room fight vs brain: tick-equal for 9000
ticks to the victory, and a save taken in phase 2 restores into a fresh
world both ways and plays on equal to the win (and equal to the world
that never stopped). A first try installed the entry on a tape world
by hand; a tape world has no native population, so the adds had no
owner. Room worlds it is.

## The law folds into admission's module (king-full-5)

The eight-module cap is the per-level instance budget, so the
coordinator's call (Jake away) was to fold, not raise it. Only Nalati's
admission projection has frame room for the King (221 fields, 248
channels, 41 signals joined, under 256). Format 2d00197b adds
`brain.shares` (the module's other names); the pnpm patch carries it.
The two share a `begin` signal and admission sends it with no fields, so
`goldenKing.as` asks `Read.present(0, Field.present)` first: a new sdk
helper, held as a patch (sharddev tmp/king-full-5/patches) for the next
sdk release, frozen here with WS_SHARDDEV at that clone. The pins are
the folded module now (admission's names from Nalati's built product,
`admission-frame.json`); both compares and the room-entry test stay
tick-equal on it, and the old unfolded pins are gone.

## Real builds, and the shared module's two declarations (king-full-6)

`arena-entry-brain` now reads Nalati scratch builds with `king` off and on
instead of faking the row lookup. Nalati's brain row is the reference law's,
hazards and floor alike. The fight itself stops at install: admission's program
and the King's brain run one module, and `ReturnProgram.owned` keeps one
instance per module, refusing a second declaration of it. The two declare the
same names (admission's plus the brain's) but not the same aliases, id or
params. Next: one instance per module, its declaration compared on the frame.
