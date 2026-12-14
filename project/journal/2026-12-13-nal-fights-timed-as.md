# The night patrol's law in AssemblyScript (HA18, lane nal-fights)

The TS reference (`timedReference`) proved the patrol could be a
bodiless brain. This is the law as Nalati writes it:
`behaviour/timedBrain.as`, copied to
test/fixtures/encounter-brain/timedBrain.as, over Nalati's own
`weather.as` (fixtures/encounter-brain/timed/weather.as, verbatim).

How it is built (test/helpers/timedLawModule.ts), the Titan's way:

- weather.as's generated binding is swapped for `timedSub.as`, an
  in-module frame the law writes per sub-call. Random, radial and its
  list pass through to the brain's own binding.
- `timedRows.as` carries what the rows fix: the memory layout (the
  riders' and lines' blocks, checked packed), the patrol's numbers,
  and the projections' signals.

One change from the reference: how the verbs split across calls. A
call's outputs are capped at 128 (memory written plus verbs). The
reference cut every 19 verbs. Stage 0 writes the whole step's memory
first, though, so the AS law fills each call to the cap instead, and
its `again` carries the next verb's index plus 1. The verbs come out in
the same order. The only draws are the step's and the arrows', so the
stream sees no change either. Over the night: 2,605 calls, 378 of them
`again` rounds, at most 107 outputs and 20 verbs in a call.

The distance the fire projection reads uses V8's two-term hypot,
written out in the law (portableMath's `hypot2`), so its bits match
the old law's.

The two sides and the scenario moved from the reference's test to
test/helpers/timedLawSides.ts. Both tests now use them; the reference's
test is unchanged otherwise.

Proof: test/encounter-brain-timed-law-as.test.ts runs 3 tests, green.

- The night's 2,220 ticks, line for line: 4 shots, 293 tears, 4
  retired, 9 riders.
- Saved and restored at ticks 270, 700, 1500 and 2100. The reference's
  own 2300 lies past the scenario's end.
- The two wrapper breaks turn it red.
- Done by hand and not committed: dropping one steering mark in the AS
  source turned it red at tick 42.

The guest was frozen with sharddev 69d0f416.

The fold into Nalati's weather module does not fit. The brain's own
frame is 199 fields and 253 channels (133 memory slots and 20 verbs
of 6). Joined with the weather module's names, that comes to 290
fields and 314 channels, and a projection takes 256 of each. See
Nalati's journal for the on-build.
