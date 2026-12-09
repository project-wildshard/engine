# HOST-AUDIT engine readers, seventh session (2026-12-09, lane ha-engine)

Engine main at a9844b3cc carried the 0.96 pin, HA9's climate reader and
HA18's arenas, but main's `ci` hadn't finished green since the pin:
each push cancelled the queued run. So the session waited on one green
run to cut v0.1.132, and built in the worktree meanwhile without
landing (a land would have cancelled that run again).

## HA18: mover arenas

- A `mover` arena rides its native `world/movers` row. Its `at` is in
  the mover's frame: each step the fight's centre is the mover's pose
  applied to `at` (YXZ, as the mover's body turns). A fight on a deck
  follows the deck; a player left behind is out of the arena, and a
  `left` reset ends the fight.
- The pose comes through the fight ports (`fight.mover`), read from the
  movers runtime. A mover arena whose mover isn't there is refused by
  name at install.
