# HOST-AUDIT engine readers, tenth session (2026-12-10, lane ha-engine)

Started at 03:58 UTC on 9aff52cf2, its full `ci` queued. The window
opens at 13:00 for v0.1.135; until 12:00 this session builds.

## HA18: `persist` keeps a fight between restarts

- `persist` (format 0.98: `wounds`, `place`) was admitted and read by
  nothing, and no production cell passed `ports.encounters`, so every
  fight's record was the stub that keeps nothing.
- A data cell now lends its fights the world's save
  (`keptEncounters.ts`, the room's `options.saves` under the cell's
  instance). Only a row that declares `persist` is lent a record; any
  other keeps nothing, as before, so no shipped fight changes.
- The save is a new key, `shard/encounters` v1 (in the lock): by
  encounter id, the record (beaten, reward taken, wins) and the parts
  the row names: `wounds` (health share and phase) and `place` (the
  body's spot, yaw and the world stamp). The boss continuation and its
  `checkpointSchema` are untouched, so old snapshots still restore.
- HA29's rules: a record no row keeps any more is dropped at the next
  write; a place taken under another world stamp is not restored; a
  restore from a continuation reads nothing kept (the continuation
  holds the fight).
- The fight looks at what it keeps once a second and writes only on a
  change. Wounds come back on a waiting fight as its checkpoint (the
  phase, health held to that phase's threshold), so a fresh world's
  boss waits hurt where the last one left it. A beaten fight keeps no
  wounds; a spawned boss out of the world keeps no place.
- Known: a kept place is set back without an open-ground check (a
  creature has no `settle`; it is placed as the leash's return does).
- Proof: `test/encounter-persist.test.ts`, the fight's own round trip
  and a data cell reopened on the same save.

## HA17: the deck's `carry` and `clearance`

- Standing on a huge mount's deck already worked (the motor carries
  feet on any kinematic body). What nothing read was the follow
  driver's `carry` and `clearance`. Both are now motor rules on the
  deck's body (`markDeck`), which the room (`movers/mover.ts`, fresh,
  rebuilt and reconnected bodies) and the page (`followedMovers.ts`)
  set from the same `follow` rows (`deckOf`), so both sides step the
  same law. Any other body is untouched.
- `clearance` is read as the headroom over the deck in which a rider
  off its floor still rides with it: a jump on a walking mount lands
  where it left, as on a ship's deck. After a move that leaves the
  ground, the motor keeps the anchor while a ray down from the feet
  meets the deck within `clearance`; the next step carries the feet
  (`carryAloft`) before the move, as a grounded step does.
- `carry`: a rider who leaves the deck and its headroom (walks off,
  or jumps clear of it) gets the deck's motion at the feet, this
  step's carry over the step, added to their velocity; air control
  then wears it down as any air speed. Without `carry` they keep none
  (today's behaviour for every platform).
- The hand-over is read in the same step it is made, so no new word
  goes into the predictor's motor ring; the anchor (aloft too) rides
  the existing one.
- Proof: `test/mover-follow-deck.test.ts` (riding, a jump in the
  headroom, leaving with and without carry on the room), and a new
  motion-parity scenario `A4.hop-on-a-deck` (hops, then a walk and
  jump off the swaying deck, marked as a carry deck for that scenario
  only): the page's Player and the room's PlayerSim agree tick for
  tick (ratchet empty). The first land marked the course's deck for
  every scenario and moved the recorded motion traces (a trace jumps
  on that deck); marking it per scenario keeps them.
- For format: SHARDFILE says "headroom kept over its deck"; the
  engine reads it as above. If format meant something else (a mount
  refusing low cover), say so and the reading moves.
