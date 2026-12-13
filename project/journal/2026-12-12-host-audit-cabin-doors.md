# HOST-AUDIT HA12: the cabin doors become door movers (lane cabin-doors)

`serverDoors.ts` was the engine's last reader of `data/physics.generated.json`: it read each leaf's hinge matrix there,
found the baked leaf by its piece tag and swung it by hand, one zone's way. The coordinator picked the winch's new `door`
mode (format `plan/cabin-doors`) over changing the hinge, so Sky Reach's hinge proof stands.

What the host does with a door row:

- The mechanic swings it toward the side its world flag holds, `seconds` either way, eased in and out (the page's
  `buildingDoorYaw` now calls the same `doorSwingYaw`, so page and server cannot drift). Its boxes stand off while it
  swings and until no player is within its rearm radius, as `buildingDoorCollides` did.
- The flag is the truth. A press (a world act named by the row's id, from within reach of the hinge) turns the flag and the
  door follows. That is what makes saves easy: a live room already keeps `door:<id>` flags, so an older room save says
  which doors stand open, and a fresh world whose flag is up boots with the door standing open rather than swinging.
- J106: a press passes only when the row's `when` holds in the presser's own books, and a `bar` box (baked, found by its
  exact shape, as a native quest gate's) stands for every player whose books fail it, phased for the rest.
- A door joining a world saved before it was a mover takes out the baked piece of its own id: the old save's physics
  still stands the old leaf.
- The page's own building save (`platform.buildings`) seeds a fresh room's door flags, so its open doors carry too.

Seeding goes through the host's effect commit, not `world.restore`: a composed lane's world refuses a wholesale restore.

## Pine's harness, first pass (later the same day)

Built Pine twice in a scratch clone (base, and `WS_HA_PORTS=doors`) against
this branch. Two save refusals came up, both from the old door path:

- The decision save contract listed `source.movers` whole, so six new door
  rows refused every old save. A door's whole state is its world flag, it has
  no end that signals a decision guest, and it runs in its own joined step.
  So the contract now leaves door rows out, the same way it leaves out a
  mover's `view` (HA13).
- My first Pine cut dropped the leaf solids from the bake. That moved the
  bake's tag owners, and an old save then failed with "Saved native world
  owner is missing". Now the bake stays as it is, and the door host turns
  off its own `piece:<id>` leaf, both on a fresh install and on joining an
  old save. A disabled leaf is still found by owner, so the bar search
  skips the leaf twin (the mill's leaf and bar are the same box).

After both fixes, Pine base vs doors: tape, walk, four fights, rain and
rivals are tick-equal. An old save restores on both builds, with bodies
identical over 900 ticks. A doors save is refused by the base build
(instance registrations), as expected: a rollback carries only the flags.
