# Pine's "selected-discovery stall" is the spawn download on a slow link (lane pine-discovery)

> Written by: Claude (agent), lane pine-discovery.

w3-ship held v0.1.142 on "Pine stalls at `start.app:selected-discovery` for about 60 s before any spawn file loads"
(`2026-12-11-host-audit-w3-ship.md`). I looked for a lookup, a wait or a retry that is slow for Pine only. There isn't
one. The stall in the frames is the spawn download itself, on the slow link from the first try. No engine change.

## The frames came from the slow-link run

`tmp/w3-cut/k4-142/` was cut from `qa-WtrPqg/smoke/K4/K4.mp4`. That file was written at 01:56Z, by the 02:04Z QA run
(`qa-WtrPqg/smoke/verdict.json` `at`). That's w3-cut's run, when the MacBook measured 31 KB/s with the train's 1 GB
download going and about 1 MB/s after it. The same run failed K3 (131 s), K5 and six K6 cells. The 04:03Z run on the
better link kept its frames in `qa-yRgHAi/candidate-store/`, and that folder is gone. Its verdict
(`~/.cache/wildshard/plan-artifacts/release-qa/w3-cut/train-v0.1.142-a7f8c0eb/staging-1/verdict.json`) has K4's samples
and nothing more: no request failed, no modal, and no second document in 90 s, so the download never finished.

The same verdict gives the link at that time. K6's Pine leg went from tap to the post-download reload in about 53 s,
so roughly 1.5 MB/s for 73.3 MB. It reached the reveal at 58 s and missed the cell's 60 s budget by a hair. Driftwood
took 28.7 s and Nalati 49.7 s in that pass. The 8 to 16 s zones are the small ones. K4 ran a few minutes earlier and
its download didn't finish in 90 s, so the link was under about 0.9 MB/s for it.

## What selected-discovery waits on

On a phone, `prepareSelectedShard` reads the zone's `discovery.json`. That path isn't in the spawn manifest, so the
spawn hold keeps it until the whole set has landed (`wildshard.prepare:unlisted:/shardfiles/<slug>/discovery.json`).
So `app:selected-discovery` lasts as long as the spawn download, on every zone and every release. The START row sits
at 99 % "shard list" all that time. The stuck card names that step whenever no file lands for 20 s, and its
"Connection OK (3 ms)" is a ping, not a bandwidth reading. On a 0.3 MB/s link the first wave of four parts (16 MB)
lands nothing for a minute. That's the "0 / 821 files" in the frames.

## Measured here (MacBook, one headless WebKit, iPhone 13, K4's path, staging's live files)

The v0.1.142 runs served the release dist (`train-v0.1.142-a7f8c0eb/dist`) at staging's origin through Playwright
routes. The v0.1.139 runs are staging's own page.

| build    | cooked zones | spawn download | tap to play |
| -------- | ------------ | -------------- | ----------- |
| v0.1.139 | 2.6 s        | 23.5 s         | 49.4 s      |
| v0.1.139 | 3.0 s (r)    | 30.2 s         | 48.4 s      |
| v0.1.142 | 1.4 s        | 52.9 s         | 65.5 s      |
| v0.1.142 | 1.4 s        | 28.4 s         | 40.4 s      |

(r) is the same page with a no-op route, to price the routing in. The "World files" wait (bd00da2de) never showed:
the cooked indexes are in by 1.4 s. The part reads go in waves of four, each part read once, and the same parts are
read on both builds. On the slower v0.1.142 run, single-stream curl to the bucket measured 1.7 to 2.2 MB/s. Download
time follows the link, and v0.1.142's post-download boot is faster than v0.1.139's (about 11 s against 18 to 26 s).

So production v0.1.139 behaves the same way: same 73.3 MB and 821 files, same hold, and selected-discovery spans the
download. Neither the 90 s wait, nor its retry ladder, nor e45a5451f's shared part reads added time.

## For the release

v0.1.142 as cut (a7f8c0ebd) needs no engine fix for this. On this link Pine reaches play in 40 to 65 s. That passes
K4's 90 s, and K6's 60 s cell only when the link holds above about 2 MB/s. Pine's 80 MB first load is the tight one,
so the link reading should be taken while QA runs, not only before. Keep the candidate-store frames of a held run
until someone has read them: the 04:03Z frames were gone before anyone looked, and the older run's frames were read
in their place.
