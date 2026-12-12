# HOST-AUDIT Wave 3: v0.1.142 held again on a good link (lane w3-ship)

w3-ship took the held v0.1.142 train over from w3-cut, whose context had filled up (see
`2026-12-11-host-audit-w3-cut.md`). The link watcher waited for two readings in a row at or above 2.5 MB/s, with
load under 5 and no vitest running. The bar was 3 MB/s until the coordinator lowered it: at 2.5 MB/s Pine's 79 MB
takes about 32 s, well inside QA's 90 s. It resumed the train at 03:31Z, on readings of 3.2 and 4.3 MB/s at load
2.3.

The train got further than before and still held. Exact release CI 48912066753 was green, the staging tag and
archives were verified, and the production page upload was already in the ledger. Candidate QA ran twice (LR5). The
first try failed Doctor and K6. The second (04:03Z) failed K4 (deep link) and K6, both on pine-hollow ("never reached
play within 90000 ms"). Every other zone reached play in 8 to 16 s.

The link isn't the cause this time. K4's video (`tmp/w3-cut/k4-142/strip.png`, frames at 5, 20, 55 and 65 s) shows
START at 99 % ("6.0 of 6.1 MB, shard li...") with the download at 0 of 821 files for more than 60 s. At 41 s the page
shows "Taking longer than it should", stuck at `start.app:selected-discovery`, Connection OK (3 ms). The download
starts only after that, and has 29.1 of 73.3 MB when the 90 s run out (`last.png`). So Pine's selected discovery
stalls on staging for about a minute before any spawn file loads. That is the class of bug bd00da2de named on
v0.1.140 ("Discovery of ... answered 404"), and the slow link only hid it.

The lane's rule for a hold on a good link is to stop and report: no third supersede. Production is still on
v0.1.139, the alias hasn't moved and npm next isn't published. The resume command is unchanged:
`WS_LANE_NAME=w3-cut node src/scripts/release-now.mjs --live`, run once Pine's discovery stall is fixed or proven to
be staging-side.

## Correction: the frames came from the wrong run

The frames above came from `qa-WtrPqg`, the 02:04Z run on the slow link, not from the 04:03Z run they were meant
to judge. The 04:03Z run's video is gone. Lane pine-discovery (`2026-12-11-pine-discovery.md`) found no Pine stall.
On a phone, selected-discovery holds until the whole spawn download lands, so it lasts as long as the download. The
04:03Z verdict shows Pine downloading at about 1.5 MB/s while the QA browsers shared the link. Pine needs more than
2 MB/s during QA. The watcher now waits for two readings of 6 MB/s and logs a small sample every 2 min while the
train runs (`link-qa.log`), so the next hold can be judged on the link during QA. Lesson: cite frames only from the
run being judged.
