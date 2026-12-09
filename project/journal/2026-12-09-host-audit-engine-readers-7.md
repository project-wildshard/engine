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

## HA7: the graph probe knows the style ops

- Format 0.98 spreads `sceneMask` and `worldField` into `GRAPH_OPS`, so
  `graph-glsl.test.ts`'s walk over every op meets them. The probe now
  gives a `field` rule a world x, z and names a mask channel (`ink`) or
  a field. It passes on 0.96 (where neither op is in the table) and on
  0.98 (checked against the format checkout), so it lands before the
  pin.

## Format's two asks before 0.98: scripted fights and quest givers

- A `scripted: true` encounter is refused by name at install. Format
  0.98 says such a fight waits for its decision row to begin it, but no
  ABI id names a begin verb yet. Engine would otherwise start it when a
  player walks into the arena.
- A quest's `giver` is read. A quest with a giver starts only after the
  player finishes a conversation with that dialogue: the talk raises
  `#given:<quest>` on the player's book, and lowering adds it to the
  quest's `startWhen.all`. A giver with no `startWhen` used to start at
  once. Each player keeps their own flag.
- Both read the raw row, so they land on the 0.96 pin. 0.96 has neither
  field, so nothing changes for a shard on 0.96.
