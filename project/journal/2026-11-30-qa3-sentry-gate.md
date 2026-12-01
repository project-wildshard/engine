# Sentry send gate outlives a crash (opus-qa3-sentry, 2026-11-30)

Meta QA 11-30 row 3: the cook's test event `810e1969` was dropped as `error_usage_exceeded`. Read in Sentry's stats:

- The month's 5,384 accepted errors (from 11-01) passed the free plan's 5,000 on 11-23. wildshard-game took 4,692; its
  `staging-automation` environment (agent proof runs) sent 4,398, and the `map-tile-missing` warning (GAME-A6, -8K) sent
  3,696 of those. wildshard-server sent 638 (SSH login alerts, 11-10 to 11-15, stopped by S16). api-server sent 51.
- SENTRY-ZERO bounded that sender on 11-23 (SZ2 `dd1dc0946`: warnings never send, agent sessions 1%, 10 events a tab
  session). Since 11-25 every project together asked for about 38 events in six days, roughly 190 a month. The quota stays
  spent until the period resets.

What was still open: `serverSendGate` lived in process memory. The rooms server restarts 2 s after a crash
(`Restart=always`, no start limit) and the cook 5 s after one, so a crash loop sent one event per restart, and the hourly
cap of 20 allowed 14,400 a month per process. Now the ledger sits in a small file (`$WILDSHARD_HOME/sentry-gate.json`,
the cook's `COOK_HOME/sentry-gate.json`) and SENDS_PER_DAY (24) bounds each process: the staging and production rooms and
the cook send at most 3 × 24 × 31 = 2,232 a month. `test/dedicated-sentry.test.ts` sends ten restarts' crashes (10 events
before, 1 after) and a new kind every minute for two days (never more than 24 in a day).
