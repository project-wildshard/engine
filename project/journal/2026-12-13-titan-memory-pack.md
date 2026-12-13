# The old fight's state is the brain's memory (HA18 step 3, titan-2)

Before writing the reference program, the memory layout has to hold
the law's whole state, or the saves cannot compare. `packTitan` writes
the law's part of `OpenArenaFight.snapshot()` (life, clocks, the
couple, each rider's member, the whirl gate, the pose, the looks, the
spear, the fire flags, the boundary's mask) into the brain's columns;
`unpackTitan` reads it back. On the real fight, at step 5,500 (two
riders riding) and 6,700 (the grass burning), it round-trips exactly.

Two layout changes fell out: which riders the law still holds needs a
slot (`riders.on`, a bit per site), and the hazards' decision dt does
not (it is set and spent inside one update), so the count stays 165.
What stays the host's: the field's cells, the whirls' wander laws and
draws, the burnt queue, the boundary's pending effect, the heart
target, the view cells.
