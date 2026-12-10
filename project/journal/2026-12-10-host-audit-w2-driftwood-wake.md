# HOST-AUDIT HA18: a scripted fight's row runs while it waits (lane w2-driftwood, second session)

f94d002fe gave `PhaseEncounter` a begin verb (5) for a `scripted` fight, but no decision row could ever send it. Two
things stood in the way, found by porting Driftwood's Captain onto it:

- `ShardDecisions.lifecycle` enables an encounter-bound row only while its fight is `fight`, so the row that is meant to
  begin the fight is asleep the whole time the fight waits for it.
- `DecisionHost.validateCommand` admitted encounter verbs 1 to 4 only, so a 5 was refused before the encounter saw it.

Now a row bound to a `scripted` encounter is also enabled while that fight waits (armed or dormant), and the binding
ids enabled only for that are kept apart (`waiting`), so `start` and `stop` still mean what they meant: the fight began,
the fight ended. A fight that ends and waits again cancels the row's staged work and timers as before. The save carries
`waiting` only when a row is in it, so no other shard's decision continuation moves by a byte; restore checks every
waiting id is an enabled one. Verb 5 is admitted.

While it waits the row hears every event an enabled row hears (another body's death, a flag), so a guest guards its
fight handlers by its own state. Driftwood's `captainWake.as` does (`State.fighting`).

The proof, on Driftwood (shard switch `wake`, sdk main d0aa572e, format main plus the three w2 format branches): the
shrine journey's own inputs (test/ci/shrine-journey, recorded as a tape, ~20,600 ticks, the three glyph shards, the
altar, the Captain beaten), old against new. Up to the press every body and the 51 events are equal. The Captain's row
calls at 10 Hz and its command lands on the next step, so he stands 2 to 7 ticks after the press instead of on it; with
the press on the tick where that lag is one whole call period (6), every one of the 32 events after it (27 player blows,
his 2, his death, `dead:captain`) lands exactly 6 ticks later, his place is equal through his rise and within 1 cm after,
the player's within 0.5 mm (the player creeps on the shrine's slope while the 6 inserted still frames pass).

Found on the way: with the `camps` switch on, sdk 0.10.6 compiled the Captain's actor handle as 13 and the engine
numbered him 35, so his row was refused (`unobserved actor`) and held, and he never struck. sdk main's camp handle fixes
(69645c23, 0ed59a5a) cure it; the port's proofs must run on sdk main.

ALLOW_BRANCH=1: plan/w2-driftwood in a scratch clone (`shard-driftwood/tmp/w2-driftwood-2/engine`), engine worktree
slots full.
