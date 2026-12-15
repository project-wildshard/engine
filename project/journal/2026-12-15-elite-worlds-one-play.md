# The elite room compares, one play a file (lane f114)

Written by: Claude (agent), lane f114 (HOST-AUDIT).

My land of 17f2521d9 carried elites-4's engine (c4a7d45c8..818cc011e). It turned main red on J295's file budget, with no
test failing: pouncer-world-as ran 125 s, herd-world 137 s and wind-world 195 s, all over 2x the 60 s budget, and ten
more files were amber. The elite lanes timed these files at 20-30 s on the MacBook, and CI runs them 4-5x slower. The
coordinator's order: one play a file, each play cut to the shortest run that still reaches its checkpoint, and every
file's local time x5 under 50 s. That rule now applies to every carried test file before it lands.

Where the time went: a play steps two or three whole Nalati rooms (~1.8 ms a world a tick here), for 800 to 3,700
ticks. The per-tick `toEqual` was ~5% of that, and setup ~2 s.

What changed (test/helpers/sameWorld.ts, used by herd, howler, pouncer and wind):

- `expectSame`: `isDeepStrictEqual` first, then `toEqual` only on a difference. The verdict is still `toEqual`'s.
- The world saved mid-fight and stood again retires after `STOOD` (240 ticks) of playing on alike, so a play runs
  three worlds only for that window.
- `PlayCut`: `stop` ends a play at a tick, with its story so far. `start` plays the old world alone to a tick, then
  stands the brain's world from that save and compares from there. That is the `across` path each elite's saves file
  proves: a room saved before the switch, standing under the brain.
- howler and pouncer lure from 40 m, not 12 m: the leash comes in 830 and 1,050 ticks, against 1,050 and 1,610.
- wind gains a `leash` play: run far off at once, then home and the fall, in 850 ticks. The fight's own leash comes
  2,700 ticks in. The fight itself is cut three ways: to the first grounding (740), then struck and phase two
  (700-1,800), then phase two's second grounding (1,760-2,300).

The 11 elite files are now 49, and each break is its own file too. Cut ticks come from traced runs on the pinned
product and are noted where they matter (the charge lane runs to 755; her first howl closes at 254). Locally, with
two workers, the slowest is 8.8 s and the median about 6 s.

My own timed-world split (0aaa00e8e) also failed the new rule: its two `-saved` files took 11.8 s. Each is now two:
`-saved` (saved after tick 600, stopped at 2,000, past both strikes) and `-saved-dawn` (saved after 2,200, stopped at
3,000, once the dawn has dissolved the line). Measured at load average 12 they scale to 7-9 s quiet.

script-seats-v2 failed once in 17f2521d's run (action 1 where 2 was expected). It passed on 1e039545 and 0aaa00e8, so
I record it as a load flake (SLOW-AUDIT 6).
