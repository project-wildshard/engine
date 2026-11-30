# READY settles the card

> Written by: Claude (opus-play30), 2026-11-29. Meta PLAY-IN-30S TP4.

Jake's 11-28 paste ended with an open gap of 6817 ms after `audio`, while his card showed a gap of 1.2 s. A local
headless boot with the Developer hold on reproduces it: copy the diagnostics 6 s after READY and the `finish` row reads
6274 ms "on"; copy at once and it reads 130 ms. The loading timeline kept accruing wall time after READY, so the paste
counted the seconds the card sat held before Copy. `LoadingTimeline.settle(at)` now closes the account at the READY
instant (`Loading.done`), and the paste's rows and gaps are what they were at READY.

The paste's request-free stretches (3.7 s in Jake's) now name the load steps that ran in them, most time first, so a
stretch with no request reads as the page working (spawnDetail, shaders, firstFrame) rather than an unexplained hole.

play30.mjs copies the held card's diagnostics (`--copy-after <ms>`), so the proof reads what Jake would paste.
