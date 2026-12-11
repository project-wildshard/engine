# Live saves across Pine r25 and Driftwood r20, and the shelter report retired (lane w2-tail-pd)

The w2-ship-pd lane reported that saves from Pine r21 and Driftwood r16 are refused now that the r25 and r20 pins are
on main. Jake: "plays unchanged" includes live players' saves. So: which saves do live players actually hold, and does
any of them stop working when the next release carries these pins?

## What production runs and saves

- The signed production release (serial 83, engine 26c3feb22 = v0.1.138) names Pine r21 (0.0.20) and Driftwood r16
  (0.0.15). Both are baked grid cells, so the placement file (serial 27) doesn't advance them; the rooms run r21 and r16
  until a release names the new pins. The catalogue's live heads are already r25 and r20.
- play.wildshard.io is a world build (`__WS_WORLD__` names production.json): every player plays in a dedicated room.
- A dedicated room saves no world state (docs/dedicated.md, C7): a release or upload restarts every cell's scripts from
  their declared start, as every release always has. What a player keeps is their PlayerDoc in Postgres: place, health,
  seats, store, ledger and the quest book with each part's state.
- A refused doc is the real risk: `DedicatedRoom.place` refuses the seat (`doc: ...`) when `QuestBook.restore` throws,
  that is, when the book names a part the new build doesn't register or a different quest set.

## The proof: docs from the live pins seat on the new ones

On engine main 728122cba, with the r21 and r16 tarballs from the pin cache next to the installed r25 and r20 (scratch
test in `tmp/w2-tail-pd/engine-saves`), for each zone, on the lead seat and on an added seat:

- a room on the live pin seats a player, who makes real progress (Driftwood: the castaway's talk and chest, the flint;
  Pine: three resin for ten pitch bolts at Mott's counter), plays about 3,700 ticks, has a quest moved to its next step, and
  leaves: the room writes its doc (5.2 to 6.0 k characters);
- that doc seats in a fresh room on the live pin (control) and in one on the new pin. Neither refuses. The book
  exported on seating is equal on both (flags, quests, every part's text), no part restarts, and after 600 ticks of
  walking the quest steps, flags and position are equal too.

The parts are the same ten on Pine (`dialogue`, `chapter`, `cable`, `gear`, `board`, `trader`, `ammo`, `pack`, `feats`,
`reading`) and seven on Driftwood on both builds. The released epoch-2 doc (v0.1.36, Driftwood) seats the same on r16
and r20 (its old `chapter:driftwood.finale` restarts on both, as it does today).

## Solo worlds

Only a solo build saves a world snapshot. A world saved on r21 or r16 is refused whole on r25 or r20 (`Incompatible
simulation snapshot`: the camps change the level and the bodies), and the grid opens a fresh world and carries its
progress (HA29, HD23: progress kept, scripts restart): flags, the quest step and receipts carried, and it plays on 600
ticks. This is what `test/released-save-play.test.ts` and `test/save-host-ports.test.ts` already pin. No production page
serves a solo build.

So no live save is refused by these pins, and no engine change or release is needed for saves.

## shelter-contract.yml retired

The daily report job read `actors/shelter.json` from a pinned zone, Pine by default. Pine r25 drops the file and no
pinned zone ships a herd shelter now, so it would throw every morning. It goes with its proof script: both are
deleted the same way in w3-deletes' HA9 delete (92861d9e2, `plan/w3-engine-shelter`), so that branch rebases clean.
The shelter host itself and its tests stay for that delete.
