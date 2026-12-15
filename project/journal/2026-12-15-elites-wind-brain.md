# The wind elite flies by a brain (HA18, lane elites)

HOST-AUDIT HA18's elites, the wind elite first (nal-fights' advice: one body,
the smallest law). Qyran's law (DiverBrain's wind pattern) runs as an in-step
encounter brain when a product's encounter names one (`wind: true`, entity the
elite's id) or a test lends one (`lendWindBrain`); otherwise the old law flies.

- The host keeps the lair (EliteCore: rules, records, leash, phase two), the
  body (stood where the law says, bound, lifted to its marked height), the
  stoop's contact (`touch`), the throw (`dash`), the tell's line and the
  moments (views `wind`, `hide`, `cry`, `grounded`, `signature`). EliteCore's
  calls are entries: `begin` stands him, `reset` the leash, `phase` 2, `update`
  his tick (flag 1 engaged + 2 leashing), `think` the look, `hit` the head.
- encounterBrain gains `call` (an entry with the host's own numbers) and
  `release` (the host took the body back), and the `yaw` verb's second number
  1 sets the heading too (the old law wrote `yaw = desiredYaw`). No brain used
  `yaw` before, so nothing else moves.
- A step is cut with `again` where the old law read the world after moving
  the body (the ground under his new place, his head after a turn) or where a
  host effect lands before a draw (the stoop's blow before the cooldown draw).

Proof: test/encounter-brain-wind-world.test.ts, Nalati r24 in a room, old law
against the TS reference lent as its brain, 3,655 ticks: three tells, two
groundings, a wing and a head hit, a 30-damage stoop, phase two, a leash and
his fall, every body, row, stream and word equal; saved mid-tell and stood
again, equal. Two breaks (a nanometre of height, a late cooldown) turn red.

## The AS law (same day)

`test/fixtures/encounter-brain/windBrain.as` is Nalati's `behaviour/windBrain.as`
(the law as the module runs it), with one generated file, `windRows.as`: the
brain's memory and verb slots by its frame's ids, the frame fields and entries
it reads, and the rows' numbers (test/helpers/windLawModule.ts; Nalati's
generator writes the same over its fold's names). Sin, cos, atan2 and hypot
are the sim's portable math, copied as the King's law has them.

Proof: test/encounter-brain-wind-world-as.test.ts, the same room story
against the AS law compiled over r24's rows: tick-equal, saved mid-tell and
stood again. A wrapped break (a yaw a nanoradian off) turns it red, and a hand
mutation of the source (the wave's sin as cos, not kept) turned it red at
tick 1, so the compare does run the AS. The guest pin is frozen from sharddev
main (WS_FREEZE_GUESTS=1).

## Nalati's fold (same day)

Format plan/elites 02dfc567: a `wind` brain names no declared actor (his
body is the elite roster's), and the yaw verb's doc line. The engine's
format patch is now v0.114.0..02dfc567 (it was ..767fae05).

Nalati plan/elites folds the law into the mounts module (163 fields and 94
channels, output room 96; the joined frame fits). With `elites` on, its
build is valid at 714 files. encounter-brain-wind-product.test.ts plays
the on build against the off build tick for tick, saved mid-tell and stood
again (WS_NALATI_ELITES_ON and _OFF name the builds; skipped without).

## A room the old law saved (same day)

The ride harness's `WS_ACROSS` (an off build's saves restored in the on
build) refused at once: the old host saves version 1 (DiverBrain's wind
columns), the brain host read only version 2. A live Nalati room switched
to `elites` would have refused to stand. I reversed the earlier call (no
migration, as the patrol had none): the brain host now takes a version-1
save, its columns as the brain's memory (mode by the old picklist, the
centre's x and z, the target, over, phase two), its body the brain's.
New tests: the TS reference world and the product test each stand the old
law's own save under the brain, mid-tell, and play on equal.

Proven on Nalati plan/elites builds (off vs `elites` on), engine at this
commit's parent plus the change: ha-port-compare 2,940 ticks identical;
ha-ride-compare WS_FIGHT WS_ACROSS 13,736 identical, restores equal;
WS_STALLION=argymaq WS_ACROSS 41,500 identical, restores equal.
