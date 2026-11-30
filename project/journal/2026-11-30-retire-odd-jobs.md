# Retire odd jobs (meta RETIRE-ODD-JOBS, J559)

- OJ3/OJ4: main-watch writes `main BUDGETS green (run N)` on a green budgets run and `main red UNCLAIMED run N` when a
  first red reaches no session. land.mjs and main-push.mjs claim an unclaimed red (`CLAIM main red engine run N`) and
  still push. Meta's `scripts/alarms.mjs` turns these receipts into STATE's Alarms list and the session brief: no rows,
  no long-running coordinator.
