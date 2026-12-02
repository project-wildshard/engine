# Lean release (meta LEAN-RELEASE)

- LR1: the release timer is gone. `release-timer.mjs` became
  `release-now.mjs`, one command a lane runs (`--live`). It refuses on a
  held lock, a cut under an hour old, outside 08:00-22:00 Cancún and
  nothing new; release-due's window is one hour now and its launchd
  reminder is deleted. The train's `--on-demand` went: no cut inside the
  hour. Why: the 4-hour timer was ~2 h of a commit's 4 h median wait.
