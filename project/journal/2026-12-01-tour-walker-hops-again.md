# The tour's walker hops again after a lost hop

> Written by: Claude (lane opus-fer30), 2026-12-01. Meta FAST-ENGINE-RELEASE FER30.

FER30's census of 37 release holds over v0.1.101 to v0.1.112 found every cause
fixed or owned. The local proof (3 loopback tours in a row at 95acae008) then
held on one leg: driftwood-isle -> pine-hollow, "The walker timed out on the
gate approach (walk waypoint (-235.0, 0.0)) (feet -235.6, -5.5)". v0.1.100's
staging tour held the same way at (230.3, -3.4).

- A traced replay of that leg stalled at (-235.6, -4.4) and (-4.4, 235.6),
  on the ground at y -0.78: beside Driftwood's entry decks, which stand at road
  height (y 0) over the shore. Only a hop climbs that 0.78 m side. Both stalls
  cleared on the first hop.
- `unstick` hopped once, then only side-stepped until the walker made 3 m of
  headway, which it never did against the deck. And a hop was one 0 ms tap: the
  page keeps a press for 120 ms (`InputService.buffer.ms`), so on a loaded page
  whose frames come further apart, the tap lands in no frame and is lost.
- Now every other stall step is a hop (`unstick`), and a hop is three taps
  150 ms apart (`takeStep`, shared with `road-reentry-proof.mjs`). Tests:
  `test/zone-entry-tour.test.ts` (a lost hop is tried again; the taps' gaps).
