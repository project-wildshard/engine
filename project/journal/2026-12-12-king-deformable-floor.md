# The King's sand is a deformable floor (HA18 step 5, king-full-3)

Step 5 moves the King's fight onto generic engine pieces a
`combat/encounters` row names. The first is the floor: format 0.113's
`floor` (a square heightfield, raised boxes and logs, a publish rate)
answered by `DeformableFloor` in `src/shared/engine/world/`.

It is `ArenaRoomGround`'s sand, renamed and cut loose from the King's
room: the chamber square is the floor, the coffin plinth and the
pedestal step are boxes, the fallen beams are logs. The test builds
that floor from the real room rows and drives both through 400 random
piles, drains and clears: every cell, every walkable height probed in
the square, the publish clock, the wire rows and the snapshot match bit
for bit. Setting the beams' sink to 0 fails it at once.

That compare is why the format grew a log `sink`: the beams lie 2 cm
into the sand (`r + sqrt(r^2 - d^2) - 0.02`), and a floor that can't
say so answers 2 cm high on every beam.

What the floor does not cover, on purpose: the room answers heights in
a 1.4 m band past the chamber's x walls and down the dromos. Off the
square the floor answers nothing and the brain's `ground` (the room's
own height) stands, which is the dromos number exactly; the x band is
behind the walls. The compare in Nalati will say if anyone stands there.

The native half followed: `NativeFloor` (`src/server/engine/physics/`)
is `NativeArenaSand` over a `DeformableFloor`: the clock publishes, the
vertex means go into one owned `HeightPatch`, a save carries the grid
and the collider, a quiet restore borrows it. Side by side with the
room's native sand on the same piles it leaves the physics world, the
wire rows and a mid-run restore identical, step for step.

Next: `PhaseEncounter` running `brainFight` over these pieces.
