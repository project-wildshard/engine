# The Titan's brain row, from the real rows (HA18 step 3 begun, titan-2)

`titanLawBrain` starts with the brain row, laid out from Nalati's built
rows: each projected state (life, clocks, the support couple, three
riders' members, the whirl gate) as `<group>.<key>` slots with its
decision accumulator as `acc.<group>`, then the pose, the body's looks,
the spear, the fire flags and the boundary's mask. It came to 165, not
the design's 159, and the frame broke on both sides (262 fields, 261
channels). Format now takes `track` as a count (3 riders, not 16 add
slots) and the row writes at most 15 verbs a call: 236 fields, 255
channels, pinned by `encounter-brain-titan-frame.test.ts`.

The memory names are the sim-read slot's too (`brainSlot`): `life/hp`
reads `life.hp`, a pose cell writes `pose.bend`... except a cell is
named bare (`bend`), so the view slot's cells need the `pose.` prefix
when the reference program and Nalati's module are written. Next: the
reference program, whose sub-calls restore each projected state from
these slots, call titan's existing projection, and write it back.
