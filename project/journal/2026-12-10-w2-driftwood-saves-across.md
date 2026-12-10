# HA18, HA29: a room saved before a fight's flags and posts restores after them (lane w2-driftwood, fourth session)

Driftwood's Wave 2 switches move the Captain's wake and win onto his encounter row's `flags` (HA18) and his retry onto a
respawn post, so the row's `respawn` goes (HA29). A live room saved on the old build carries both encounter rows in two
contracts: the encounter step's own (`encounter.<id>`, the whole fight spec) and the decision host's (`decision.declared`,
its `encounters` list). Both compared the saved text exactly, so every save from before the flip was refused
(`Incompatible encounter snapshot`), and "plays unchanged" includes live rooms keeping their saves.

`src/shared/engine/sim/encounterSaveContract.ts`: a save checks its encounter rows without `flags` and `respawn`. Neither
changes what a saved fight's state means (the same boss machine, body and decision guests); they say what wakes the fight,
what its win files and where it stands again. Exact text still matches first; otherwise both sides are parsed, the two
fields dropped, and compared key-sorted. Every other field still refuses (`test/encounter-save-contract.test.ts`). No save
shape changes, so `check:saves` is untouched; this is the restore check only, like the decision host's view-channel rule
beside it.

## Proof

Driftwood scratch (`shard-driftwood/tmp/w2-driftwood-4`, engine plan/w2-driftwood 78ec8d9aa plus this, sdk main, format
0.110 branch): the shrine journey recorded on the live build (shard main 525ded2, 20,729 ticks), saved at 5000, 19000
(before the altar), 19900 (mid-fight) and 20680 (after his death), each restored into the build with the switches on and
played to the end plus 600 ticks: every body, the player and every flag equal every tick at full precision, all events
equal. Without this the same saves are refused.

The `stands` switch is not covered: it reorders the room's bodies (the Captain before the camps), so the level fingerprint
and the perch pools' thrower indices differ, and a live room's save refuses. Driftwood 0.0.18 already ships camps without
it, so the lane keeps `stands` off.
