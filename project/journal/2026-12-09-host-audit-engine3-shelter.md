# HOST-AUDIT engine lane 3, third session: the camp shelter is a goal (2026-12-09)

Lane ha-engine3, HA15. The coordinator's call on the second session's
difference 4 (stance): a camp shelter gives the body's brain a goal, as
the old herd shelter moved a herd's wander goal; it never steers. A
sheltering deer still flees.

## What changed

- `campShelter.ts` publishes a goal per body (`campShelterGoal`), a
  disc round the place, and no longer calls `setMotion` or
  `cancelAttack`. The hunt brain's `wanderGoal` port reads it first
  (then a declared herd's goal), so the brain walks there the next time
  it wanders, as it walked to the old herd goal.
- One place per camp, not per body: the nearest to the centre of its
  standing bodies within `reach`, picked when the weather first holds
  and kept until the camp lets go (the old herd picked one tree per
  herd from its centre, once per shower). Herd mates no longer split
  between two trees (the second session's difference 1, in part).
- The goal's radius is `spread` (at least 1.5 m), never past a model's
  own shelter radius: the old `spotR`.
- After letting go each body that sheltered gets its camp's home (the
  centre and reach of its bodies' places) until it is within 1.5 m of
  that reach, then is its own again. The format already said a camp
  goes "home `back` seconds after it clears"; before this the camp just
  dropped its bodies where they stood.
- A brain that never wanders (a pursuer, a diver, none) does not take
  the goal, so a camp of those does not shelter. No shipped shard
  declares a camp yet, so nothing that sheltered stops.

## The proof

- `test/camp-port-pine-shelter.test.ts`: the forest zone shipped (its
  herd shelter on its WASM program) against its camps with the old rows
  as camp shelters (rain band at `wet`, `reach`, `spread` = `spotR`, a
  `world/tags` point on each tree of `bigTree` and up), the same herd
  and the same held player. Through two minutes of rain every member of
  the herd stands within 5.7 m of a big trunk in both (old 1.8 to 4.2 m,
  camp 0.7 to 2.6 m); a blow on a sheltering member makes it flee in
  both (6.4 m and 7.2 m in three seconds); a minute after the rain the
  herd stands nearer home than under the tree in both, and the camp
  gives no goal. Tick parity is not possible: the two pick different
  trees, so the shared ai stream draws differently.
- `creature-camps.test.ts`: the shelter as a goal (barn, models, the
  crown not the roof), the home walk, and a skittish body that flees a
  player from under its shelter and walks back in after.

## What is left for the zone's own WASM (not camp fields)

The old program's rules that are one zone's tuning, for the zone's
WASM v2 decision rows if it wants them back, not new camp fields:

1. Which tree: the old scores trees by height (0.8) and crown cover (12)
   less distance; the camp takes the nearest.
2. When to let go: the old shelters above 0.3 rain and holds until rain
   is under 0.05 (hysteresis); the camp shelters inside its band and
   lets go `back` seconds after leaving it.
3. The home hold: the old holds the herd within 10 m of home for 90 s
   after the rain; the camp walks each body home once and lets it be.
4. The trunk clearance: the old's spot is 2.2 m off the trunk toward
   home; the camp's goal is centred on the trunk.
5. The herd centre: the old moved the herd's centre to the spot (so a
   fallen deer came back under the tree); the camp leaves it at home.
6. Saves: the old saved each herd's shelter; the camp re-reads the
   weather on restore and picks again (the brains' saves keep their
   walks).

## Codex round 1 (3 MUST, 3 SHOULD)

- Fixed: the goal's 1.5 m floor came after the model cap, so a small
  roof gave wander points outside its cover. Now the spread is floored
  first and the model caps it.
- Fixed: the walk home went to every body of the camp, so one that fell
  and stood again elsewhere inherited a walk it never began, and rain
  that found no place cancelled walks home. Now only bodies the shelter
  sent out walk home, and only a found place replaces a walk home.
- Fixed: a place past the camp's leash is not its own (the leash turned
  the bodies home before they got there, all shower long).
- Held, documented: a group controller (pack or herd row) does not read
  the goal. The engine stands no camp inside a group controller yet
  (the pinned roster rule wants the group's exact members), so that is
  the row that wires it.
- Held, documented: a restore while the camp walks home loses the walk
  (the state is not saved); the brain's own leg still finishes.
- Added: a test of the nearest-to-centre pick, keeping it as the camp
  moves, and the leash filter.

## Codex round 2 (3 MUST, 2 SHOULD)

- Fixed: the leash filter measured the place from the camp's centre;
  a body's leash runs from its own spawn, and the goal spreads round
  the place. Now a place is the camp's only if every body's leash
  holds the whole goal from that body's spawn.
- Fixed: a body that crossed home on its way out to the tree, just as
  the rain cleared, was marked home and kept walking to the tree. A
  body is home once it is there and has stopped wandering.
- Fixed by refusal: a camp of fixed points can stand inside a group
  controller (its ids the controller's roster), and a controller takes
  no goal. A shelter on such a camp is refused by name at install
  rather than reporting bodies as sheltering that never move.
- Held: the nearest place is picked before the brain finds a dry,
  walkable point by it; a flooded nearest shelter would hold the camp
  for the shower. The old program had the same shape (one pick).
- Held: no test of a model under 1.5 m (the floor-then-cap order).

## A camp-only species brought no skin rig

`serverSkinRigs` read species only from `creatures.spawns`, so once the
island's boars stood only in a camp, the server files (`serverHashReads`,
`serverInputFiles`) left out their skin GLB, and the room refused:
"species driftwood.creature.boar: missing admitted skin GLB". The camp
port tests never saw it because their fixture handed the room every file
in the folder. Now the rigs come from spawns and camps, and the camp-port
fixture chooses its files with `serverInputFiles` on the edited rows, as
the cook and the worker do. Without the fix, the island port test fails
with that exact message.
