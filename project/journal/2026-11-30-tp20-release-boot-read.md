> Written by: Claude
> State: building, 2026-11-30 (PLAY-IN-30S TP20, lane opus-play30f).

Jake picked two boot reads (meta PLAY-IN-30S D2). The phone's 30 s cap is read on the MacBook once per release: release-train.ts starts
`loading-flow/release-boot.mjs` detached once the release is prepared, on the client of the main CI it was cut from
(the same memory-pinned-client budgets.yml reads), and it logs one `RED budget <key> over-hard ... release vX.Y.Z`
receipt per phone key over the cap. Nothing waits on it, so it never holds a release (J444). CI keeps its ubuntu boot
job, now with its own hard caps: 90 s for each first visit and 60 s for the return (TP19 read 51 to 86 s and 31 to 53 s
there). Meta's Alarms list shows a release's over-cap read until a newer release starts.
