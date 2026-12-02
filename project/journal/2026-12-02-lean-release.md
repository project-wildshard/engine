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
