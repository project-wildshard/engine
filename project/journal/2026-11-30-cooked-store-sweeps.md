# 2026-11-30 The cooked store sweeps where it fills

Meta odd jobs F17 (lane opus-pack-budget). v0.1.105's release train stopped in `cook-prefill`: Pine Hollow was refused with
`Over the pack budget: 3772621676 + 301903412 out of 4000000000`, so it had no cook index at 1.31.0.

What held the 3.77 GB of `wildshard-cooked` `shards/` (a census of every index and the objects only it names):

- 1,295 MB production's current cook (1.21.0 9042bac8), 728 MB more for its carried build (1.19.0), 22 MB more for staging.
- 671 MB the 1.31.0 prefill of the 26 zones cooked before Pine.
- 968 MB 27 retired 1.19.0 indexes at old zone versions (Pine 0.0.17 422 MB, Nalati 0.0.10 232, Nine 0.0.11 87, Driftwood
  0.0.12 51, Far Reach 0.0.8 49). No pin, catalogue head or channel zone table names them, and no 1.19.0 tree ever pinned
  those versions (Pine moved to 0.0.18 before 1.19.0 was recorded). The last sweep gave them a day's grace to 12-01 03:17 UTC.
- 99 MB 13 indexes under a day old (author uploads, proof zones), and 7 MB of files no index names.

Nothing on the prefill path swept (PV29's sweep lives in `cook-worker.mjs recook`), and the box's sweep could not have freed
them in time: its 24 h timer starts at boot, a little before the last sweep's own 24 h mark, so the day's skip window skipped
every other night. Today's cook bumps also stacked prefills: each version newer than every channel's was kept seven days.

The fix, outside the cook hash's closure:

- `cookWithRoom` (`cook-prefill.mjs`): the prefill sweeps (forced) before the cook when the store is past 85% of the
  budget, and once more after it when a head was refused for room, which then cooks again alone.
- `pruneCookedStore` takes the catalogue heads, keeping each head's index at every cook a channel names, so a sweep from the
  MacBook keeps what the box's would. An unforced sweep skips only within 12 h of the last.
- `planCookPrune`: a prefill that a newer prefill of the same zone version replaced is kept by neither the week nor the day,
  and a file only dead indexes name goes at once (its cook finished; CK6 puts back a file a cook reuses).

Guards: `test/cook-prune-budget.test.ts`.
