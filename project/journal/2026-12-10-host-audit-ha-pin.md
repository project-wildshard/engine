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

## Codex round 1 on the pin diff

Three MUSTs, of which two are fixed and one is answered:

- Camp handles did not match the sdk's. The sdk numbers a row's handles
  from the authored roster. The decision host built them from the
  camped roster, in which `campedShard` stands every camp's bodies as
  rows (and their `group` made the camp sort among the groups). In
  Driftwood's camps build, 34 actor and spawn handles differed: the
  monkeys were 1 to 11 in the sdk and 16 to 27 in the room. Fix,
  without moving a port's handles: both sides number the shard's own
  rows plus the bodies that its camps with points always stand
  (format `campBodyRows`, each point's id kept). A port that moves rows
  onto camps therefore keeps the handles its old build compiled, and
  Pine's King fight on the synthetic camps still plays tick for tick.
  A body that a camp draws (a camp with no points) is never named by
  a guest, so it gets a handle after all the others
  (`withStoodBodies`); it is only ever a camp-bound row's self. The
  sdk's half is in sharddev plan/w1-sdk (the same `campBodyRows` ids,
  passed as extra actors). The test checks the sdk's handle against
  the room's (5).
- `camp.centre` looked up the live herd at commit, so a camp that
  stood none threw after earlier commands in the batch had applied.
  The herd is now resolved while the batch is checked. The setter runs
  at commit.
- Answered, not changed: the sky reader refuses a key that lacks a
  field which the old reader filled from the look's preset. Codex ran
  both pinned sky products through the in-memory repair and both pass.
  Every head waits for a re-upload on 0.10.7 anyway, and the refusal
  names the missing field rather than drawing a wrong sky.

From the SHOULDs:

- A restored camp goal refuses a duplicate camp and an r of 0.
- Flock tints follow their bird into the slot that the visible birds
  pack into (`AmbientFlockDraw.tint`), so a hidden bird no longer
  hands its colour to the next one.

Left for Wave 2 (SHOULD): bounds on camp goal and centre coordinates;
refusing `camp.goal` on a camp with no brain that reads goals; the
ordinary data path's body schedule; a weather port for borrowed
decisions; and typed reads in place of the `Reflect.get` readers that
0.109 now types.

## Wave 1 additions

- View sounds on a page with no `gameplay.cues` (from w1-pine). The
  audio-bus cue router was installed only beside the melee events, so
  a view program's sounds were silent. `installPageCues` now routes the
  audio-bus cues on the page's own bank and binds only the voices those
  routes name. Proof: `page-cues.test.ts`.
- Camp creation order (Driftwood herd 6, 23 vs 25 blows). Not changed.
  Standing the camps' bodies after the shard's own rows fixes
  Driftwood, where the Captain row came first, but it breaks Pine's
  port (`camp-port-elites`: the bodies diverge at tick 77), where the
  old roster made its herds before the rows. Nothing in the rows says
  which order a port came from. Merging by name doesn't help either:
  `creature:*` sorts before `driftwood.captain`. So this needs a
  declared order, a format field (Wave 2), and is left for that.
- 85ddd88fb (the hidden camp bodies' own random stream) is in the
  branch.
- Flock tints follow their bird (Codex round 1).
- Page cues without gameplay.cues (w1-pine patch).
- The cook reads its own chain's copy. api-server 16804a0 (not yet
  deployed) keeps other chains' copies beside the old ones
  (`chain_copies`) and lists them per chain in `migrationsByChain`;
  `migrations` stays the old chain's for engines that name none. The
  cook now takes `migrationsByChain[its chainIdOf]`, else `migrations`.
  So a format move on the API no longer breaks v0.1.134 and v0.1.135
  cooks, and this pin can read the 0.109 copies as soon as the API
  lists them. The cook hash is unchanged (1.42.0, 44a525a6).

## Before landing

- The API serves 0.109: api-server v0.42.0 (ad213b9) deployed, with
  0034 `chain_copies` on Neon first. The refresh writes 60a64779 copies
  beside the 20a70058 ones, and the catalogue's `migrations` stays on
  20a70058 for v0.1.134 and v0.1.135.
- Production heads on the pin, rebased onto 32ab01c01 (the forest day
  clock fix): release-prod-play 27/27 advanced 600 room ticks. Before
  that fix, Nalati r13 refused, as it did on v0.1.135.
- The local full suite hit heavy-lane's 30-minute cap on a loaded
  machine (load ~31). The coordinator ruled that the lander's gate and
  main's full CI are the check here.
