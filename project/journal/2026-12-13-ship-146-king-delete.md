# The King's old room fight goes (HA18, ship-146)

Nalati builds with `king` on now, so every product's room entry finds
the `golden-king` encounter row's brain and floor, and the brain
encounter runs the room. The room's own fight was the fallback for a
row without a brain; with no shard left that ships one, it was dead
code holding up a second copy of the King's law. Lanes king-full-6/7
and ship-146 already proved the brain tick for tick against it, on
the flat level and on Nalati's two builds, so there was nothing left
for it to prove either.

The refusal came first, red, in its own commit: `arenaEntryBrain` on
a row with no brain or no floor must throw, naming the encounter.
Before, it returned undefined and the room quietly ran its own fight;
now a room has no other fight, so a product without the brain is
refused at prepare rather than played wrong.

What went:

- `arenaRoomNative.ts` (`installArenaRoom`), `arenaRoomFight.ts` (the
  row-driven fight, the species forwards `arenaRoomBrain`,
  `bindArenaBrain`, `arenaRoomSpeciesControl`), `nativeArenaSand.ts`.
- `bossPhase.ts`'s fixed-arena law: `fixedPhasedBossFight`, its row
  and state types, its continuation schema, and the `arena` overload
  and branch of `bossFight` and `phasedBossFight`. The file keeps the
  roaming, spawned, held and script patterns and `BossViewBinding`
  (the client's arena views still bind to it). `phasedBossFight` is
  roaming only now. No shard repo imports any of it (grepped).
- The `ports.brain === undefined` branch in `installArenaEntry`;
  `ArenaEntryPorts.brain` is required and `arenaEntryBrain` returns
  `ArenaEntryBrain`.

What moved: `ArenaRoomDoorRows` into `arenaRoomDoors.ts`, where
`arenaRoomDoors` and its ground type went private to `floorRoomDoors`.
The room's ports moved into `arenaRoomEntry.ts` as `ArenaRoomPorts`;
`ArenaEntryBody` is `AnimalSim & BrainEncounterBody`, and
`ArenaEntryFight.fight` says what it is, a `BrainFight`.
`installArenaBrain` is exported and its portal optional, so the room
tests run the entry's own path on the flat level instead of a copy.

Tests. Deleted, because they only compared the brain with the old
fight: `encounter-brain-king-law` (brain vs `fixedPhasedBossFight`),
`brain-encounter-king` (brain vs `installArenaRoom`),
`phased-arena-continuation` (the fixed law's own save), the helper
`phasedLawBrain.ts` (the law re-expressed as a brain, the reference
those compares held) and its fixtures `king-law-row.json` and
`admission-frame.json` (the King's row now comes from the pin, already
folded into the admission module). `room-sand` tested the deleted sand
alone; its two cases (the page's frozen publication, the refusals)
moved onto `NativeFloor` in `native-floor`, which used to compare the
two sands and now holds the floor to the page's loop directly.

Moved onto the brain: `arena-room-native` (all 13 room cases, J104,
J105, J107, the portal, the floor law, paid records, checkpoints) and
`arena-room-shield-return` (OF24x) run on a new fixture,
`fixtures/king-brain-room.ts`: the pinned product's brain row,
hazards and floor (as `arenaEntryBrain` finds them), the King's module
built for the flat origin, through `installArenaBrain`. The King's
module frame check went along with them. The shield test reads the
brain's `script.shielded` where it read the law's mode.
`arena-entry-brain` (the old off/on compare, untracked since aa281346e)
is rewritten brain only on `nalati-grasslands`: the room entry runs
the brain, two players take him to the win, and a save restored into
a fresh world stands and steps as the one that never stopped. A fresh
world's boot views and its republished floor wire differ from the
running world's for up to one floor period (15 ticks), so the first
15 steps compare state only, then everything for 3000.

`plains-king-host.ts` swaps the sand for a `NativeFloor` over the
room's floor, with the room's ground reading its heights. Its ticks
can't be checked: the file (and `plains-chapter-native`) already
import four modules HA5 deleted, nothing runs the `nalati-king` or
`nalati-chapter` proof kinds, and it is outside the typecheck.

All of it ran here against a scratch copy of Nalati's King-on build
standing in as the pin; the lane lands it once that build is pinned.

Rebased onto main 3b5ebae0d: five Titan brain tests that landed in the
meantime (encounter-brain-adds, -field, -pieces, -posed, -strike) named
`PhasedBossBody`, the deleted alias of `EncounterBody`. They now name
`EncounterBody`. brain-encounter-king had a one-line change on main
(the floor became optional); it stays deleted.
