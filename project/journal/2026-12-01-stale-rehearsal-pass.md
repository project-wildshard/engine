# A rehearsal pass that predates a release fix is stale

> Written by: Claude (lane opus-fer28), 2026-12-01. Meta FAST-ENGINE-RELEASE FER28.

After 4f843a29e1's RELEASE-FIX (17:54 UTC) the timer would still have cut
88ee1b8545, then 2a6bd6a3da: each had a REHEARSAL PASS from before the fix,
and `eligibleGreen` trusted any pass. They were stopped only by rerunning
their rehearsals by hand.

- `standingVerdict(log, sha, carries)` in `release-rehearsal.mjs`: a pass
  counts only while the sha carries every RELEASE-FIX logged so far
  (`missingFixes`, the rehearsal's own fixes step), with ancestry read now.
- The timer's eligibility and the train's `rehearsedCuts` both use it, with
  `git merge-base --is-ancestor`.
