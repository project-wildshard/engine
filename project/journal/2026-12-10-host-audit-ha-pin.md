# HOST-AUDIT format pin 0.109, lane ha-pin (2026-12-10)

The engine moves from shard-format 0.101.0 to 0.109.0, and the readers
other lanes held for that pin go in with it. Started 11:50 UTC in
worktree `ha-pin`. The order is the format-move one: v0.1.135 goes live
on both channels and its go-live cook finishes, the API moves to 0.109,
the API's refresh puts the copies on the new chain, this pin lands, and
v0.1.136 is cut.

## The pin

- 0.102 to 0.109 only add rows (0.103's retired page kinds have no
  migration), so the engine typechecks on 0.109 with no change.
- The migration chain does move. 0.109 adds `ha6-sky-leftovers`, a
  same-version data repair at 0.1.0.6, so the chain id goes from
  20a70058 (25 steps) to 60a64779 (26 steps). The API keeps one copy
  per (raw, target format), and its refresh overwrites that copy for
  the new chain. After the API moves, an engine on 0.101 refuses every
  copied head at a cook ("migration chain mismatch"). That is why the
  API waits for v0.1.135's go-live cook, and why this pin waits for the
  API (the format-api-gate refuses it until then anyway).
- The cook records the same output at 1.42.0 (`sameOutputFrom`): the
  golden digest holds. A held cook from the old chain no longer
  `holds` once the API's copy moves, so those heads cook again from
  the new copy. The over-cap identity heads carry their old cook, and
  the sky reader repairs those rows in memory
  (`daySectionWithLeftovers`).

## Readers held for the pin

- HA6 sky (ha-tails' `ha6-sky-reader.patch`): the page's two sky
  renderers read only the `world/days` row, which the leftovers repair
  fills. They no longer fall back to `look/keyed-sky` or `look/toon`'s
  day clock.
- Camp goal, centre and weather channel (ha-engine3's
  `camp-goal-reader.patch`, decision ids 29, 30 and 31). The guest
  manifest hunk was re-made by hand because main had added two
  guests since.
- Flock tints (the part of ha-engine2's HA16 part 2 that was still
  missing). View sounds already landed on 0.101 through 03933b70e,
  which reads the rows off the section, so that half of the patch was
  dropped.
- Crouch disc (HA20). `sensesView` now reads `crouchDisc` off the
  pinned schema's type. Its proof is in `senses-crouch-disc.test.ts`,
  which the 0.101 schema refused. A press latches the crouch that the
  toggle reads, the disc is lit while latched, the glyph goes in as
  text and never as markup, a disc with nothing that reads a crouch is
  refused, and a page with no hud draws no disc.

## Commits

- HA6 sky: renderers read the day row only (held patch, ha-tails).
- Camps: goal, centre, weather read (held patch, ha-engine3).
