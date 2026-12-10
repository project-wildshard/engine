# HOST-AUDIT engine lane 3, second session: the port gaps (2026-12-09)

Lane ha-engine3 again. The first session made Pine and Driftwood play
on camps and Nalati sneak on `actors/senses`; this one closes what
still blocks those zones' Z steps, plus three format rows (format
0.102.0, the format half of the lane).

## Old room saves after a host switch (HA29 on HA15 and HA20)

A standalone room's continuation is the sim snapshot. Two things stop
an old one restoring after a port:

- Senses: the only difference is the old stealth host's seats adapter
  (`shard.nalati.stealth.crouch`), saved with no owner left. It now
  retires by name before the restore (`retireNativeStealth`): the
  `player/stealth` system id while the product still ships the rows,
  else the one saved adapter whose value is a stealth seat. The senses
  keep no save, so the room comes back exactly: the proof restores a
  240-tick save on the old shard and on the ported one and walks both
  600 ticks with a blow every 60: same bodies, same blows, same ticks.
- Camps: the world itself changes. The level lists the camp's rivals
  (the roster made them on call) and one body moves in order, and the
  roster, rain shelter and King pose continuations have no owner. The
  exact restore is refused, as any changed world is, and the fresh
  world now carries the save's progress (`carryRefusedNativeProgress`):
  flags, each quest's step by id, other players' books, kill credit,
  the quest records (`questState`: rewards, creature records) and the
  filed receipts (`ledgerDedupe`, so nothing pays twice). Bodies,
  script memory and owners restart: HA29's rule (HD23). Before, a
  native world kept only its flags, and only on a paged cell.

Why not an exact restore on camps: the physics bytes hold the old
body set, and two rival bodies would stand with no saved collider. A
by-id restore across that is the kind of half-restore that corrupts a
room quietly; progress is what the plan says a save keeps.

Proof: `test/save-host-ports.test.ts`.

## Shelter spread bounded by the model (HA15)

A camp's `spread` rings its bodies round a shelter place. Under a
placed model the ring now stops at the model's own shelter radius (its
footprint at the pose's scale), so a 12 m spread round a 3 m crown
stands every body inside the crown. A tagged point has no size and
keeps the spread as written. Proof: `creature-camps.test.ts`.
