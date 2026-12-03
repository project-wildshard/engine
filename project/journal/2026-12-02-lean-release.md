# Lean release (meta LEAN-RELEASE)

- LR1: the release timer is gone. `release-timer.mjs` became
  `release-now.mjs`, one command a lane runs (`--live`). It refuses on a
  held lock, a cut under an hour old, outside 08:00-22:00 Cancún and
  nothing new; release-due's window is one hour now and its launchd
  reminder is deleted. The train's `--on-demand` went: no cut inside the
  hour. Why: the 4-hour timer was ~2 h of a commit's 4 h median wait.
- LR2: the rehearsal gate is deleted (release-rehearsal.mjs, its test,
  the RELEASE-FIX rerun rule, ALLOW_UNREHEARSED, the rehearsal lock).
  Cook-ahead only cooks now. The one rehearsal check worth keeping, the
  changelog guard over the notes, runs in the train before the cut,
  beside repo-kit's dry prepare. Why: it proved the tools, not the
  commit, and held releases on its own failures.
- LR3: a release tag no longer reads the nightly. The TC22 gate in
  pre-push and release-check is deleted with release-nightly.ts and its
  soak proof. A red or stale nightly stays an Alarm receipt (main-watch,
  nightly-keeper) and a same-day fix row; it never holds a tag.
- LR4: the release command's own commits and pushes skip the agent-only
  hooks (72-column bodies, the changelog push guard) through
  WS_RELEASE_BOT=1, which counts only while release.lock's live holder
  is the run that set WS_RELEASE_LOCK_PID. v0.1.108, v0.1.112 and
  v0.1.115 held on exactly these. The variable alone still refuses.
- LR5: a staging leg (candidate QA, the zone-entry tour, the live smoke)
  that fails runs once more in place before the train holds. The tour's
  retry resumes its failed crossings from the first proof, as FER34
  resumes a held attempt. A retry that passes writes `FLAKE vX.Y.Z
  <leg>: <first error>` for the weekly report; two failures hold.
- LR7: a version tag's server-release run no longer rebuilds the two
  client archives (12 to 14 runner minutes on v0.1.116); repo-kit's
  --finish attaches the staging tag's verified ones. The under-3-minute
  production half is not reachable this way: of v0.1.116's 5.7 min, the
  tag workflow (publish, signed file, production-play) is about 2.8 min
  and the server move about 0.9, so the floor is about 5 min. The
  production page cannot reuse staging's bytes: it carries its own
  channel's previous-deploy chunks (WS_PREVIOUS_DEPLOY_ORIGIN).
- LR6: `release.sh --rollback` flips a channel back one release: a new
  signed serial naming the previous build (rebuilt from that build as
  the publisher builds it), the rooms, the page alias, and on production
  the pointers and static Doctor. It first proves every zone's cooked
  index and server pack at the previous cook. Proved on staging:
  v0.1.116 to v0.1.115 (serial 181) and forward again (serial 182, 1 min
  53 s). The first run's rooms wait read /health?at=, which the tailnet
  answers 404; it lost its page step and resumed with --to.
- LR9: `release-report.mjs` prints the week's commit-to-production p50
  and p90, releases, holds per cut, burned versions, FLAKE receipts by
  leg and rollbacks, and with --receipt writes a RELEASE-REPORT line
  meta's Alarms list reads. Over the audit's windows it gives its
  numbers: 116 commits, median 4.0 h (p25 2.7, p75 7.6, max 12.0); 31
  holds and 4 burned versions over 30 Nov 20:00 to 2 Dec 16:00 UTC.
- LR10 (first release on the new command): v0.1.117, train start to
  merge-back 53 min, cut from 13cc4c2d4. Candidate QA flaked once (K6
  stick on mossgate) and passed on LR5's retry with a FLAKE receipt. It
  held once on a raced client-archive upload (server-release's
  workflow_run job published its own build between the train's list
  and upload) and resumed with release-now. The production half took
  6.5 min, the tag step 3.9 of it. The report now also prints commit to
  the production tag: the audit's own measure ran to the release commit.
- LR9, after Jake (grill Q19): the target judges commit to the
  production tag, so that is the report's headline and its p50 and p90
  are what the receipt and meta's Alarm read. The cut line (the 12-02
  audit's measure) stays second, shown and not judged. Over the audit's
  48 hours the judged numbers are p50 4.7 h, p90 9.5 h.
