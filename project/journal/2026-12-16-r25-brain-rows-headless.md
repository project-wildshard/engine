# r25's brain rows in a world with no room (lane f114)

The r25 pin and the Titan delete left two reds at land's gate, and both
came from the pin alone (the delete taken out, same reds).

`native-startup` boots Nalati through the bare `bindShardfileSim`
path: no native plan, no rooms. r25 turns `titan`, `timed` and
`elites` on, and each adds encounter rows with a brain: the Titan
(a posed body the open arena stands), the night patrol (the patrol
host's) and four elites (the elites host's). None of those hosts
runs in this path, so the declared installer found no actor for
them and refused the whole world ("Missing actor or already
installed encounter").

ship-146 had the same shape for the King: a row on a runtime boss
this world does not stand is his room's. I widened that rule to a
brain row's body that the world does not stand. Its brain's host
stands it where the host runs, and each of those hosts refuses a
body it can't find, so nothing is hidden: a world that lacks the
host lacks the fight. I tried two narrower keys first. The
`server/boss` target isn't in format's headless section list, and
every row carries `arena`, so neither worked.

`room-frame-bytes`' armed-room digest is re-taken: the room now
stands those brain rows. The plain world's digest holds.

Later, main ci (3631c255c) went red on `encounter-brain-timed-world-as`.
`timedWorld` asserted that the pin's own world runs the old timed law,
but r25 runs `timed` on and ships no old law. The pin's world is now
the brain's, and the lent AS law still has to play it tick for tick;
only a named off build is held to "no brain". All seven timed-world
files pass.
