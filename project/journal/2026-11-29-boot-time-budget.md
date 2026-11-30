# A boot time budget

> Written by: Claude (opus-play30), 2026-11-29. Meta PLAY-IN-30S TP9.

`boot/phone/*` and `boot/phone-cpu4/*` join budgets/caps.json with J546's 30 s hard cap (and the return visit's 10 s
aim as the target). budgets.yml serves the pinned preview and runs `play30.mjs --preview … --measures`: Pine's first and
return visit in headless WebKit, and a first visit in Chromium with its CPU slowed 4×, all behind a link shaped to
20 MB/s and 30 ms; `cli.mjs check` judges them with the rest. A visit that never reaches READY reads as the run's
whole timeout, so a stuck boot fails the cap instead of dropping out of the table.

Local reads on the MacBook (baked preview): WebKit first 13.1–13.4 s, return 7.6 s; Chromium CPU/4 first 19.2 s. The
baselines record from main's first budgets run, on CI's own hardware.
