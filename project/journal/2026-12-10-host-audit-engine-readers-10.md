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

## HA7: `view.worldField` (106), the engine's half

- What 100 to 105 are: `view.channel`, `clip`, `vfx`, `sound`,
  `visible` and `field`, the view ids of SCRIPT-ABI v1. Format's own
  ABI doc says they have had no adapter since Z9 (weather field tables
  give that eased state with no script), its view rows may emit only
  `channel`, `cue` and `timer`, and its decision admission refuses
  every id from 100 for a sim row. Nothing in engine reads them, and
  this session builds no adapter for them: none would replace code.
- The v2 view lane (H9) had no command region at all: its outputs are
  transforms, channels, arrays and batches. It now lends kind 10 (the
  sim lanes' 64-byte command record: binding, id, target, request, six
  f64 operands) when its rows give it a capacity and the ids it may
  carry. The host clears the counts before each call; after it, the
  directory's count must equal the header's (offset 56), sit inside
  the capacity, and each record must name a declared id from a binding
  the lane holds, a zero request word and finite operands, or the
  frame is refused (the lane's usual freeze). Records land through a
  new `command` target after the frame validated, a frozen binding's
  skipped.
- The page's world fields take script writes (`WorldFieldWrites`,
  `WorldFieldCells.write`): set, raise to at least or lower to at most
  a value in a disc, on a `script` row only, each cell then relaxing
  to rest over `relax` (script fields now relax each frame). A record
  of 106 maps as target = the field's place in `look.fields`,
  operands = channel, x, z, radius, value, mode
  (`worldFieldCommand`).
- Not wired, and why: no format row lends a view module a command
  region or names 106 (`isViewCommand` refuses it on a view row, and
  view program rows carry no `commands`). Format's step: admit 106 on
  a view row, add the view program rows' command capacity, and write
  the record layout above into SCRIPT-ABI's view lane. Then the view
  program passes both to the lane and `worldFieldCommand` as its
  target (one line in `viewProgram.ts`).
- Proof: `view-lane.test.ts` (a hand-built module's record lands; an
  undeclared id, or a lane with no region, lands nothing) and
  `world-fields-view.test.ts` (the three modes, refusals, relax).

## HA28: the setting send, on wire 1.6

- `@wildshard/wire` 1.6.0 (format's, act arm 12 `setting`: the
  widget's id as text and the option's place as a u8) is on npm.
  Engine binds it; `wire-released` moves to 1.5.0 (digest re-taken).
  The room-bytes digests move because the welcome's act table gains
  act 12; on wire 1.5 both digests held, so nothing else moved.
- The page sends: a data page (`playSteps`) and a grid cell's stay
  (`dataCellHud.ts`, while the wire is that cell's) lend the setting
  rows a send (`wirePage.setting`). A runtime plan's page is lent
  none: its room installs no route, so its choices stay its own. A
  sent pick shows until the room's index says it (or two seconds, so
  a refused pick falls back to what the room holds), and the rows
  repaint each frame when the index changes, so an index that arrives
  later, or another seat's choice, shows without the pointer.
- The room refuses an index field an item projects
  (`targets.itemFields`): that field is the item's to write.
- The dedicated room's account document keeps the indexes: player doc
  v3 adds `settings` (each declared index field by name; v2 reads back
  with the defaults). On import they go back when the player's seat
  is in the script lane (a pending write retried each step), only for
  a field a setting still declares, at a place its options still have.
- Codex round 3's list, where each stands: per-player flags stay as
  every flag on the lead's book is (the lead's are the world's; the
  setting flags are claimed personal at the first choice, so no other
  player reads them); `writes` stays the page's (the wire carries no
  words); the rest is above.
- Proof: `setting-write-back.test.ts` (the live codec's act, the
  account copy and its restore), `declared-settings.test.ts` (send,
  pending pick, repaint, no send), `wire-values.test.ts` (the act
  reads back through wire v1), `contract-cross` and `room-frame-bytes`.

## Fix forward: the grapple register rows

- cf556638c (HA5, ha-engine2) made the server grapple tool load only
  when a shard declares it, so only driftwood-isle, nalati-grasslands
  and nine-dragon-stack reach `grapple/course.ts` and `grapple/sim.ts`.
  The register still named 27 users each, and `host-register-feed`
  went red on main (e098db5f9). Its session had ended; the
  coordinator gave the fix to this lane. The two rows now name the
  three products that measure them.
