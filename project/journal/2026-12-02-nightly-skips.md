# 2026-12-02 nightly verdict skips (lane opus-nightly-alarm)

- A release proof (run 47007693431) skipped cook-cache, and its bare
  `main NIGHTLY green` cleared meta's cook-cache red from run
  46810273745 before cook-cache was proven. `verdictReceipt` now ends
  a verdict with ` (skipped: <jobs>)` (or `(jobs unread: ...)` on a
  green), and `jobGreenReceipts` writes `main NIGHTLY JOB green ...:
  <jobs>` for a single-job dispatch that ran green after it (run
  47034987056). Meta 00eab2a3's Alarms clear only the red jobs a newer
  run ran.
