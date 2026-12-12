# A hazard's period goes optional (HA18, lane king-full)

The King's full port needs hazards his brain moves every step: a ring
that grows, a beam that sweeps. Format 0.113 (built, not released)
gives a hazard `drive: 'brain'`, and such a hazard may touch once or by
chance instead of on a clock, so `every` goes optional for it.

Engine read `row.every` as a number in the phase clock, so engine main
stopped typechecking against that format: format's push gate refuses
it. The guard reads the period through a widened type and skips a row
without one. On today's 0.112 pin nothing changes (every row has its
period); no phase can start a driven hazard, so the skip is for types.
The test pins it: a hazard with no period stands idle on the clock.
