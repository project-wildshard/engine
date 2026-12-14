# The night patrol's host runs a brain (HA18, lane nal-fights)

patrolNative now has two paths. With no brain, the old PatrolLaw runs
as before, byte for byte. With one, a bodiless roster brain runs the
law: from the product (an encounter whose brain has `body: none` and
`arrows.rows` naming this patrol's rows, with its project module), or
lent by a test (`lendTimedBrain`, which wins). The brain's ports are
the host's own pieces: riders from the population drawn by `present`,
the tear said at a seat, an arrow flown, counted and said as the old
shot. Its borrowers (the Titan's storm riders, Qara Batyr's line) read
a `PatrolOwnerLaw` facade: riders, `killsTonight` (the memory slot
`kills`), and spawnRider, spawnLine and dissolve through `ask`.

The save holds the brain's continuation and its quiet riders in place
of the old law's snapshot; the rest (arrows, poses, readiness) is the
same.

Proof: test/encounter-brain-timed-world.test.ts. Two Nalati rooms
from the pinned r24 product, one old and one with the reference law
lent as its brain. They step together for 4,200 ticks of night: the
riders come, two fall to the player's blows, the dawn dissolves the
rest. Each tick, every body, rider, arrow, shot, hit, pose, the
player and the world's streams are equal. A save taken mid-line and
stood again plays on alike.

A correction: the earlier "9 elite cases fail the same on base" was
the worktree's stale product copy (0.0.21), not the base. On the real
r24 pins (`pins.ts install`), all 16 elite, patrol, King and Titan
room test files pass (53 tests).
