# The patrol's brain, shrunk to fold into weather (HA18, lane nal-fights-2)

nal-fights stopped on where the night patrol's AS law can live in Nalati: its
own module breaks the nine-instance budget, and the weather fold broke the
frame (290 fields, 314 channels). The coordinator's call (Jake away): shrink
the brain, no cap raised, no other module merged.

- Ten verbs a call, from twenty. `again` already carries the rest.
- The columns the host never reads ride one word: a rider's on, quiet, fx,
  group, slot, variant, steer and seq; a line's on, mode, dir and seq. Each is
  `mul` x a small code; a signed name's -1 is the top code; seq is unbounded,
  so the word stays a whole number well under 2^53. `kills`, `r<k>.dead` and
  `r<k>.dying`, which patrolNative and its borrowers read, are untouched.
  Memory is 82 slots (133 before).
- The TS reference packs behind its `get`/`set`, so the law's body is the same
  line for line. The AS law (fixture copy of Nalati's timedBrain.as) packs in
  `rg`/`rset`/`gg`/`gset`.

Weather is batched (16 requests a call), and that took a format change
(format 767fae05): a brain's `shares` carries the module's batch, and a shared
module's output room need only hold memory, a verb and `again`. Four pages hold
102 at that batch. `brainProgramRow` now carries the batch, or a folded brain's
v2 row is refused as "Invalid projection declaration" (the failing-first test
in encounter-brain-timed-verbs).

Proven again, on the pinned r24: the reference vs PatrolLaw (3/3: the night,
saves at 270/700/1500/2300, a break red); the AS law vs PatrolLaw (3/3) and
the same AS law at the fold's room of 102 (saves at 700 and 1500); the room,
old host vs the lent reference and vs the lent AS law (4,200 ticks, two kills,
a save mid-line), 140 s each.
