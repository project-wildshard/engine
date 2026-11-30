# Retire odd jobs (meta RETIRE-ODD-JOBS, J559)

- OJ3/OJ4: main-watch writes `main BUDGETS green (run N)` on a green budgets run and `main red UNCLAIMED run N` when a
  first red reaches no session. land.mjs and main-push.mjs claim an unclaimed red (`CLAIM main red engine run N`) and
  still push. Meta's `scripts/alarms.mjs` turns these receipts into STATE's Alarms list and the session brief: no rows,
  no long-running coordinator.
- OJ5/OJ7: release.sh takes ~/.cache/wildshard/release.lock (release-lock.mjs) under its shell pid for the whole run;
  a second release refuses and names the holder, a dead holder is taken over, children pass via WS_RELEASE_LOCK_PID.
  After merge-back it runs meta's ship-nudge.mjs --send so plans whose Ship row this tag carries hear it.
- OJ6: release-timer.mjs decides (release-due cadence, main-watch green, no lock, nobody started the tag) and runs the
  whole train as lane release-timer; launchd io.wildshard.release-timer installs as a dry run.
