# HOST-AUDIT engine readers, eighth session (2026-12-10, lane ha-engine)

Main sat on b3ba2a728 (ha-engine3's camps and senses, the 0.101 pin,
the r5 open-plot pins) with its full `ci` still running, so this
session built in the worktree and held its lands until the v0.1.134
cut had its sha.

## HA14: arms from `items.arms`

- `armsSlots.ts` projects `combat/items` `arms` onto the held slot
  grammar the server's arms (`prepareHeldArms`, the arsenal the
  engine stands when no plan names a held host) and the page's claims
  (`held.claims.prepare`) already read. Each slot's held document is
  its item row's `held`: a blade's passes, a bow's, a polearm's or a
  firearm's page. A firearm keeps its muzzle light (the presentation's
  own default); the arms carry no polearm `geometry` or blade starter,
  so neither is written.
- The arms win over `held/slots.json`, so a ported shard can keep its
  client plan row naming the file it dropped. Slot ids are the arms'
  own, and the arms id gives the step and input namespace as the
  file's did, so saves restore either way (the test plays the pinned
  arsenal both ways tick for tick and swaps saves).
- A tool (grapple) slot is refused by name: the arms carry no
  presentation file for it. No shard has one today.

## HA14: heal and other ticks

- A timed effect's `tick` that isn't health damage is now a
  `tickChange`: a heal raises health to at most max health, and any
  other attribute moves its base, so the effect's own modifiers still
  scale over it (two stacks of +5 stamina under a x2 modifier read
  (10 + 10) x 4). Both the room's status owner and the page's player
  binding run it, per stack, for any target the owner holds.

## HA18: scripted fights begin on a verb

- `Do.encounter(5, 0)` (`ENCOUNTER_BEGIN_VERB`, beside the guard's
  4) begins a `scripted: true` fight from its bound decision row: it
  arms if dormant and the intro starts on the next step. Players in
  the arena, or striking, never begin it. After a wipe or a reset it
  waits again, armed, for its row. On a fight that isn't scripted the
  verb does nothing.
- The install refusal is narrower now: only a scripted fight that no
  decision row binds is refused by name, since it could never begin.
- Format: please name verb 5 in the encounter command's docs.
