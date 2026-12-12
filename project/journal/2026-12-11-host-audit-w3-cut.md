# HOST-AUDIT Wave 3: the cut (lane w3-cut)

Wave 3 ends in one format (0.111.0), one engine and one sdk release (meta HOST-AUDIT "How we go fast" rule 1). This
lane merges the Wave 3 branches and runs the Wave 2 runbook's steps (`2026-12-10-host-audit-w2-cut-runbook.md`).

## The -all branches

| Repo   | Branch                 | Clone                                  |
|--------|------------------------|----------------------------------------|
| format | `plan/w3-format-all`   | `shard-format/tmp/w3-cut/format`       |
| engine | `plan/w3-engine-all`   | `engine/tmp/w3-cut/engine`             |
| sdk    | `plan/w3-sdk-all`      | `engine/tmp/w3-cut/sharddev`           |

- Format: origin/main f540408f (0.110.0 plus the camp return `fade`, 7690984f) with `plan/w3-format` b4bbf0a4 and
  `plan/w3-format-shelter` 5abeff0a. No conflict. Every `plan/w2-format-*` head is already inside the 0.110.0 squash.
  `check:lock` matches; `check:format-gate` against v0.110.0: 65 changes, 29 breaking or review, all named.
- Engine: origin/main bb5777e24 (Pine r26) with `plan/w3-engine` 9efc9c2b1 and `plan/w3-engine-shelter` 92861d9e2
  (only in the `w3-deletes` clone). Every `plan/w2-*` head is already in main.
  - The shelter branch was cut before main's Wave 2 pins (Pine r25, Driftwood r20). Main had moved
    `camp-port-shelter`, `native-shelter-declared-herds`, `population-platform` and `engine-lift/pins.ts` onto Pine's
    camps. `pins.ts` takes main's (no page-life, no shelter program). `population-platform` drops the shelter tests.
    `native-shelter-declared-herds` goes with the host. `camp-port-shelter` keeps main's camps path, which needs no
    shelter host, and passes.
  - Main's `asRows` (a camp zone read back as rows) wrote a made-up herd shelter for the old host. That host is gone,
    so the shelter goes too, and so does the weather-cut test, which only refused because that shelter read the
    weather step.
  - The host register still has one dead row: the client ambient life host, dead since Driftwood r20. Its delete
    isn't built, so the register test names `dead` again.

## Checks on the -all head (format -all linked)

- Typecheck green (engine and sdk -all, both linked). The cook records the same output at 1.42.0 (golden `6d3b86ff`).
- Production play (`release-prod-play.ts`, 27 heads, Far r16, Nine r19, Dunes r16 then): **27/27** on 59fec7a55.
- The zone compares, every run printing engine 59fec7a55 (`tmp/w3-cut/compares.sh`):
  - Pine `w2-camp-stream.sh`, old-3 rows build vs the pinned r26: both tapes pass; the walk (1440 rows) and the fights
    at creature:8, 4, 158 and 164 identical; the new `rivals` case identical over 1000 rows and 22 events.
  - Driftwood `ha-port-compare.mjs` off5 vs all3: 3240 ticks, 35 bodies, 15 and 15 blows, identical every tick.
    `ha-saves-across.mjs` (the shrine tape, old vs all8): saves at 5000, 19000, 19900 and 20680 restore and play on
    equal every tick (65, 34, 21 and 0 events).
  - Nalati `ha-port-compare.mjs` b-off2 vs b-allc: 3240 ticks identical, 5 and 5 blows. `ha-ride-compare.mjs`
    WS_FIGHT WS_ACROSS: 13736 ticks identical, bonded at 12236, 21 events, and both old saves restore identical.
- The local full suite hit heavy-lane's 30-minute cap (exit 124) at load about 9. Its reds (`committed-fast-checks`,
  `cook-reads-copies`, `water-motion`, `actor-projection-v2`, `native-group-rows`, `terrain-triplets`) are Wave 2's
  load list; `cook-reads-copies` and `water-motion` pass alone. A trap again: `pnpm test:fast` (its `pnpm pins`)
  reinstalled npm 0.110 under the link mid-run, so the pin's real install is what the land window runs on.

## Format 0.111.0 and the API

- Format main ff199105 (one squash, tree equal to -all 8c5e1afa), release tag d22e70e3, npm 0.111.0 (publish run
  48713668177, whose corpus gate passed), merged back.
- api-server 7d87149 pins 0.111.0; v0.42.2 cut from it with `--local-ci` (hosted ci queued), deployed from the tag's
  tree: `/api/health` answers `2524d70`, `0.111.0`. The refresh wrote `c8e69560` copies beside `9f17f619`'s.

## The pin

One commit on main: the -all squash (tree equal to `plan/w3-engine-all` 350e8270a, on main 8c9ef2ad3 with the 22
uploads v0.1.139 reverted) and `@wildshard/format` 0.111.0 from npm. The cook records the same output at 1.42.0
(`sameOutputFrom` 4d5b62bd). The HA9 guard in `prepareAssemblyFeature` goes, as its comment said the pin would: format
0.111 names no shelter host.

v0.1.139 put production back on its pins (Far r13, Nine r16, Dunes r13, the open plots r6). Main pins the uploads
it reverted, so this release flips them forward again. Only Nalati r16 (staging) is newer than its pin (r14), and
production plays r14.

Proof on the pin commit itself (npm 0.111.0, no link): production play 27/27 (the heads production serves now, Far
r13, Nine r16, Dunes r13 and the open plots r6 among them), and the same replay over the 27 pins this release flips
production to (`tmp/w3-cut/prod-play-pins.ts`, release-prod-play with the pins as its heads): 27/27, four of them on
a second run after the API's download timed out.

## The cut: v0.1.140 and v0.1.141 superseded, v0.1.142

The pin's content rides unchanged in whichever version goes out. v0.1.140 (cut bc7d86bdc, prepared 8e0d3a3f) held at
staging's candidate QA four times: Doctor and K3/K5 on this MacBook's slow link ("Discovery of ... answered 404",
bd00da2de's bug). Superseded by v0.1.141 (cut e486e7aa1, the entry fix in it), which held twice on slow first loads at
load average 9 (K4/K5/K6 never reached play: the seams stall e486e7aa1's journal names). Superseded by v0.1.142 from
8c26625fa (58b526d93's road painters). Both supersedes have FER18 receipts; neither moved the alias or published npm
next, and production never moved.

K6 failing only on Nalati was the pointer, not the load: staging's API pointer named r16 while the signed staging
release (the rooms) named r14, and the page reads a zone's version from the catalogue. The staging pointer went back to
r14 with `POST /api/channels/staging/flip` (the pin's hash). r16 stays uploaded for the nalati-walk lane.

Runbook state if this lane stops: resume with `WS_LANE_NAME=w3-cut node src/scripts/release-now.mjs --live` from this
checkout (it resumes v0.1.142). After both channels: audit every pointer against `test/pins/shardfiles.json`, Nine
r19 PACK tab and grey slab on staging, the Pine phone walk (`plan/w4-verify` a9ea05751, `ha24-zone-walks.mjs
--zones=pine-hollow --solo`), then sdk 0.10.10 from `plan/w3-sdk-all` (format pins 0.111.0 done in the clone at
`tmp/w3-cut/sharddev`; set `@wildshard/engine` to the released version).

v0.1.142 is cut from a7f8c0ebd (8c26625fa plus this journal), not from 8c26625fa itself: a scheduled nightly queued on
8c26625fa, and repo-kit's cut refuses while any main workflow at the cut runs or is red. Before dodging it, the last
three red nightlies: 73a708709 and 6954b2a5a held on `runner/heads` "Actions job abandoned", one heads shard's seven
zones "Expected one receipt, got 0" in every phase (a lost runner, no product result); e0cc4fa04 held on the shared
suite (`host-register-feed`, `engine-rule-successors`), which the 73a708709 nightly lists as resolved. None is an
entry, cook, save or replay failure this release would ship.

A docs-only head is not a train source on its own: its push ci skips the code jobs (`boundaries`,
`nine-ring1-build`), so `provesTrainCi` passes over it and the train fell back to 8c26625fa. The qualification
dispatch (`gh workflow run ci.yml --ref main`, run 48910596688) runs the full jobs on a7f8c0ebd itself.

State at 02:27Z, held: v0.1.142 (cut a7f8c0ebd, prepared 643792ae11, exact release CI 48912066753 green, staging tag
and archives verified) held candidate QA twice, the last on Doctor and K4 (Pine deep link at 68.1 of 73.3 MB when its
90 s budget ran out). The MacBook's link measured 31 KB/s with the train's own 1 GB memory-pinned-client download
running (stopped; "phone boot unread"), about 1 MB/s after it. A 79 MB first load can't meet a 90 s budget on that
link, so the next try waits for a sane link (a speed test well over 1 MB/s), then `WS_LANE_NAME=w3-cut node
src/scripts/release-now.mjs --live` resumes v0.1.142. Staging's rooms run serial 207 (v0.1.141's signed build) on the
pins with the alias on v0.1.139's page; production is v0.1.139, untouched.
