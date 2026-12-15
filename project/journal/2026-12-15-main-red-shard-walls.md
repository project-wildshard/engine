# Main red: a lapsed quarantine and a snapshot per frame

Lane f114, 2026-12-15. Main stayed red after the elites split
(8c3498b36) and the Titan return fix (76f56fd73). It wasn't the new
elite files: none of them was amber or red on either run. Two other
things went wrong.

## The shard walls: one file that never finishes

Shard 5 (8c3498b36), shard 24 (76f56fd73) and shard 30 (the re-run,
49671009896) each died at the 300 s wall with no vitest summary and no
`shard-N-ordinary.json`. Each held about 300 s of file time over three
workers (100 s of real work). The plan's membership against the printed
files showed the same single missing file every time:
`test/open-arena-brain-room.test.ts`.

That is my Titan old-vs-brain compare. It was quarantined on 12-13
because it runs minutes a file. Its 48-hour entry lapsed at 22:08:49 today,
13 minutes before 8c3498b36's run started, so it went back to the
blocking cohort and stalled whichever shard drew it.

Fix: J200's one recorded extension, to 12-17 22:00 (inside 48 h of the
first deadline). The Titan delete (W4 step 5) drops the compares
before then. The lesson: the delete should land before an entry's
first deadline, or the extension before it.

## The loadout proof: 6.5 s of decision snapshots

`test/ci/native-loadout.proof.mjs` went 8-14 s, then 19-21 s, then red
at 26 and 34 s against its 20 s cold bar. A CPU profile put 6.5 of 19 s
in `borrowedDecisions.snapshot` / `decisions.snapshot`. Its King fight
reads `nativeGroundBossObservation` twice a tick, and since HA18 that
called `fight.continuation()`, which serializes the body's decision row
on every read.

The observation never uses that row. It now reads `fight.lane.memory()`
and `fight.adds()` / `fight.addHandle()`: the same facts, nothing
serialized. Locally, at load 14: 19.7 s to 6.7 s for that case. The bar
stays at 20 s.
