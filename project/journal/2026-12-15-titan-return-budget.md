# The Titan return test waits 300 ticks, not 4,000 (lane f114)

Written by: Claude (agent), lane f114 (HOST-AUDIT).

My rider-refill test (test/open-arena-brain-return.test.ts, 1e039545b) went amber on main at 69 s, streak 2: one more
amber run turns it red. Probing it showed the cost was a wait that did nothing. Each side stepped while the Titan was
`dormant`, up to 4,000 ticks, for a change that only the tie brings. So both sides waited the full 4,000 ticks.

The storm now gets 300 ticks to start, then the tie. Locally the file takes 3.6 s, against 12.8 s before. It is still
red without the fix: with the brain's `returned` port emptied, the rider stands again with 21 arrows, not 24, at a
different post.
