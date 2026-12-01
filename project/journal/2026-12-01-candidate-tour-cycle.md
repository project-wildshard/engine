# The candidate tour never started

> Written by: Claude (lane opus-engine-bugs), 2026-12-01. Meta FAST-ENGINE-RELEASE FER14.

v0.1.110 held twice at staging go-live, step "zone entry", with
"driftwood-isle -> far-reach: The browser did not complete the zone-entry
smoke". Both the legs and the text were made up: `runZoneEntry` printed that
fixed pair whenever the tour exited non-zero without writing a verdict.

The real cause: FER7 (86b478137) made the tour walk the candidate beside
candidate QA. On that path `zone-entry-tour.mjs` dynamically imports
`staging-qa-candidate.mjs`, which imports `page-release/flow.mjs`, which imports
`zone-entry-tour.mjs` back for `smokeGap`. The tour ran `main()` under a
top-level await, so the tour module was still evaluating; the import waited on
it and it waited on the import. Node found nothing left to run and quit with
exit 13 and "Detected unsettled top-level await", in under a second, before a
browser opened. v0.1.110 was the first release carrying FER7, so the candidate
tour had never run. Machine load played no part.

Reproduced on a local build of 009e1f5f overlaid with the deployed candidate's
exact bytes: exit 13 at once. With `main()` called without a top-level await,
the same candidate tour walks its legs.

Fixes: the tour's entry calls `main()` and sets the exit code in `.then`, so a
cycle back to the tour finds it evaluated. The go-live now throws
`tourDied(code, log)`: the exit and the tour's last HOLD, browser-lane or
Node warning line, and keeps `zone-entry.log` in the evidence.

Guards: `test/zone-entry-tour-candidate-entry.test.ts` spawns the candidate
tour with an empty root and needs its own HOLD refusal, never exit 13 (red
before the fix), and checks `tourDied` names no made-up leg.

## The rehearsal starts the scripts too

The FER17 rehearsal passed this cut without loading the tour. It now has a
`scripts` step, after the prefill puts its clone at the candidate:
`checkScripts` starts the zone-entry tour (`--check`), staging QA
(`--check`) and the page-release flow (`--print-env staging`) through their
real entries, and fails on any non-zero exit, naming the script, its exit and
its Node warning or last line. The tour's `--check` takes the candidate path's
dynamic imports, so tonight's cycle fails there with exit 13 in seconds.
`test/release-rehearsal.test.ts` carries tonight's cycle as a fixture tree.
