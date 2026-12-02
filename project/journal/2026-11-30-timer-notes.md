# The release timer's notes

- 02:55 UTC 12-01: repo-kit release-branch.mjs refused v0.1.108's prepare ("notes need one to five plain-language bullets"): the timer wrote a heading, a paragraph and every commit. `timerNotes` writes one release bullet and up to four subjects, features and fixes first, each clipped to 142; the test holds repo-kit's rule.

- 08:45 UTC 12-01: v0.1.111's merge-back held on npm-final: the publish finished at 08:24 but `npm view --prefer-online` said 0.1.107 until after 08:39. `latest()` now reads the registry dist-tags endpoint first, which named 0.1.111 at once (FER22).

- 14:05 UTC 12-01: the timer's v0.1.112 prepare push was refused by the changelog push guard: its notes kept the raw subject "fix(npm-final): read latest from dist-tags". `timerNotes` now writes each subject in plain words and keeps only bullets `noteProblem` takes; the rehearsal's notes step runs every bullet through `noteProblem`, since a dry prepare never pushes (FER23).

- 17:00 UTC 12-01: v0.1.112's staging smoke tapped 4 s after the alias move and the domain answered 404 for one code file of the new build for a few seconds (the edge had not caught up), so the page showed its "a file is gone" card. Go-live now waits until the domain serves every file the build wrote (`waitForFiles`, `unservedAt`, FER25). The timer could not rerun a prepared tag that held and was handed back ("nothing new since v0.1.112"); `resumable` finds one and the timer resumes it (FER26).

- 18:10 UTC 12-01: cook-ahead and a hand rehearsal of 4f843a29e1 ran at once in the shared tmp/rehearsal; one deleted the other's notes and logged a false REHEARSAL FAIL, which would have kept the timer from cutting it. A rehearsal now takes tmp/rehearsal/.lock (waits up to 20 min, else exits 3 with no receipt) (FER31).

- 19:35 UTC 12-01: v0.1.113's merge-back waited about 10 minutes for the registry's dist-tags to name 0.1.113 after the publish run ended. `release.sh --merge-back` now starts `npm-final.mjs --detach` and returns; the check writes `DONE vX.Y.Z npm latest` or, after an hour, a `RED vX.Y.Z npm latest` receipt for meta's Alarms list (FER37).
- 19:40 UTC 12-01: v0.1.113's release CI started a server-release run before the staging upload published the server book, so it held ("no server book") and go-live dispatched a second run (3.5 minutes); the staging cook then waited for the preparation client, built only after the exact CI. The train now takes staging right after prepare, builds and uploads the staging page (book first) with the MS9 observer seated, builds both client archives beside the exact CI, and the devserver-client job skips a release that already holds both (FER33).

- 19:55 UTC 12-01: v0.1.112's staging retries re-proved what had passed: attempt 4 walked the whole tour after attempt 3's passed, attempt 3 ran all of candidate QA after attempt 2's, and each rebuilt and re-uploaded the page; a lane taking over started from attempt 0. The stage clone now lives in tmp/release-stage until staging passes, go-live takes `--legs-from` and keeps a leg that passed on the same deployment and rooms serial (resuming a tour held on crossings), and the train reads any lane's held attempt for the tag (FER34).

- 20:05 UTC 12-01: local QA (4.8 to 7.7 minutes) ran before prepare and the exact CI (3.1), which do not read it. It now runs beside them from the cook prefill on, with its own line on the stage clock, and the train holds on it before the staging book upload (the book lets the CI's signer switch the rooms) and before npm next. A local QA hold now burns the prepared version, as a staging hold does (FER36).

- 20:10 UTC 12-01: the candidate tour gave its three walkers fixed batches of 5, 5 and 6 crossings, so it ended with the slowest (v0.1.111: 5.0 minutes of walking for the first walker, 3.0 for the third, 17.1 for the tour). The walkers now take the next pending crossing from one queue (`walkQueue`); a CI loopback batch keeps its fixed slice (FER35).

- 12-02 00:50 UTC (opus-coord): the rehearsal reported only "Node.js v24.18.1" when repo-kit refused a cut with no exact green main ci (e5d4a9b99, cede44b6b). failLine now keeps the last Error line. FER14.
