> Written by: Claude
> State: building, 2026-11-30 (meta FAST-ENGINE-RELEASE, lane opus-fer).

- FER1: the release timer no longer runs `release.sh --published` after the tag. That wait polls npm for an hour, but
  npm latest is only dispatched by production go-live, two steps later, so the first live timer release would have
  sat 60 minutes and held. Production now follows the tag at once; merge-back's `npm-final.mjs` stays the one npm wait.
  The timer starts releases only 08:00 to 22:00 Cancún (grill Q22). The static Doctor's inputs were env-only and never
  set under launchd: the origin defaults to play.wildshard.io (the only one `--human-static` takes) and the key comes
  from `~/.config/wildshard/e7-release-signing.pub.hex`, refused unless it equals the pinned key. Found on the way:
  repo-kit's prepare refuses without `ASSISTED_BY`, which launchd never sets, so the timer now runs its steps with
  `SKIP_ATTRIB=1` unless a session named its model. The dry run prints the train's order even when no release is due.
- FER2a: `versionedHit` carried only from the one hash a same-output record names, so v0.1.107 re-cooked all 27 zones
  because `a75231af` was never cooked while `b3176a60`, the same output two declarations back, was. A same-output record
  now tries the named hash, then any other cook of its cook version (newest first), each proved by its own two canary
  cooks; the canaries are the two smallest zones by the donor's seconds, not the first two live heads. A canary that
  differs still refuses. Tested with a made-up job and a folder store (`test/cook-same-version.test.ts`).
- FER2b: the MacBook threw its cook caches away with the train's scratch, so every prefill cooked cold. `runJob` now takes a
  named part cache (`COOK_PART_CACHE`) as it takes `COOK_ENCODE_CACHE`, granting either when it lies outside the jobs
  folder, and the prefill names `~/.cache/wildshard/cook-cache/{encodes,parts-<brotli>}` (the part folder names Node's
  Brotli, whose bytes a newer one may change), pruned of files no cook touched in 14 days; a part hit now touches its
  file as an encode hit already did. Proof (`src/scripts/cook-cache-proof.mjs`): sunscar-dunes cooked with ce762ed6d's job
  code (cook 1.36.0) in 32.9 s, then with 7ca832a8c's (1.37.0) in 4.9 s with 0 new encodes.
- FER2c: the worker takes a slot pool. Jobs run side by side while their slots fit, biggest first by the last index's
  seconds within each queue line, each on up to 7 slots or 1 when its last cook was under 30 s; a smaller job fills slots
  the next big one can't use yet. Without a pool it is one job at a time on the launcher's grant, as the box runs. The
  prefill passes half the cores (9 here) and can cook into a folder store (`--store=<dir>`) for a proof.
- FER2g: `src/scripts/cook-ahead.mjs`, a 10-minute LaunchAgent (`--install [--live]`), cooks the newest green main's missing
  indexes from its own clone (`~/.cache/wildshard/cook-ahead/engine`) with that commit's own prefill, under
  `~/.cache/wildshard/cook.lock` (release-lock's take/stale logic on another file). It skips while desktop-gpu.lock is held
  (a `lockf -t 0` probe), while main-watch says main is red, or while the lock is held. The prefill takes the same lock,
  waits only for a cook-ahead run of its own cook hash (then reads the indexes again), and otherwise cooks beside it; the
  prefill a cook-ahead run starts names its parent and never waits on it. First dry run: main 18c303d4f's cook aa561ae1
  lacks all 27 indexes, the chain FER2a now carries.

- FER2h: `cookHash.ts` (schema cook-hash/2) hashes each source file as TypeScript's printer writes it with comments
  removed, and the closure starts at the new `cookRunJob.ts` (runJob, its sandbox flags, limits and encode/part folders,
  moved out of `cookWorker.ts`), so the worker's queue, store, publish and sweep left it: 45 files became 39. A comment
  edit, a layout edit and a worker queue edit keep the hash; a code edit in `shardCook.ts` moves it
  (`test/cook-hash.test.ts`). `test/cook-revision-version.test.ts`'s closure edit became a code edit. Same output as
  d633e98b (recorded). Cook tests: 269 pass; two suites refused CPU admission under the cold prefill's load.

- FER3: the timer's `decide` starts a due release when an eligible green main CI run (on main, descending from the last
  build, with commits since it: `eligibleGreen`, from `gh run list ci.yml --status success`) exists, even while
  main-watch says the tip is red; no such run holds with "no eligible green main CI carries commits since vX".
- FER5: `waitForGate` refuses early: a finished signer run whose `<channel> held` notice names this build
  (`page-release/signer.mjs`, the tag's run, the release branch's or a dispatch), rooms unreadable 3 minutes running
  after the file signs, or the old serial 10 minutes after it (production names `admin.mjs restart production`). The
  train's staging `--wait=60` is gone. Fake-clock cases in `test/page-release.test.ts`.
- FER6: the train's HOLD receipt names its step and first error line (`holdLine`: the staging verdict's deploy finding,
  such as "signed candidate", else the train's stage); the timer's names the failed step's last error line
  (`stepHold`, stderr teed through to its log).
- FER8: `src/scripts/release-preflight.mjs production vX.Y.Z`: signing key file against the pinned key, wrangler whoami
  and the wildshard-play Worker's versions, gh auth and every `secrets.*` name server-release.yml reads, ssh to the box,
  `wildshard-config show cook`, the cook's /health and both rooms `/up`, all at once. The train runs it before the cut
  and the timer as its first step; page-release reads the key file when the variable is unset. On the MacBook: ten PASS
  in 4.6 s.
- FER7: staging-deploy runs candidate QA and the zone-entry tour at once (`candidateLegs`); the alias moves only once
  both pass, and the tour no longer follows the live smoke. The tour takes `--candidate <version url> --root <clone>`
  and walks the candidate under the staging origin through candidate QA's own transport (`openQaCandidate`,
  `bindCandidateBrowser`), so it checks this build there against the signed staging rooms. The train no longer holds
  the staging leg on npm's public listing: once the npm-publish run proves next, `npm-next-listing.mjs` runs detached
  and writes `DONE ... npm next verified` or `RED ... npm next`. Not yet proved: a real candidate tour (the next
  release's staging leg, FER14) and the loopback tour on the local rig.
- FER1, the hand-run path: v0.1.107's lane sat 58 minutes in `release.sh v0.1.107 --published` after the tag, waiting on
  an npm listing only production go-live starts. The engine wrapper now runs `published-guard.mjs` first: it refuses
  unless production's version.json serves the tag, naming production go-live and merge-back's npm-final.mjs
  (`ALLOW_PUBLISHED_EARLY=1` is the J381 hatch). The runbook no longer sends a lane to `--published` before production.
- FER9 to FER11: the production half is one resumable command, `release.sh vX.Y.Z --production`
  (`release-production.mjs`), shared by the timer and the hand path. A ledger beside the evidence skips a finished step
  only while its proof still holds. The production page is built and uploaded before the tag, the tag waits for that
  upload, and the timer starts the upload beside the staging train. The signed step reads the tag's publish run: a held
  signing stops before check, and a red production-pointers job holds only when the API's pointers differ. From
  v0.1.107: `--published`, `--merge-back` and npm-final refuse until production's page names the tag's build
  (`ALLOW_PAGE_BEHIND=1`), npm-final waits for a live run and names gh's error, and a train rerun on a tagged release
  names `--production`.
- FER2c, FER12 and FER13: an unindexed pin is estimated from its bytes, so the warm 27-zone prefill into a fresh store
  took 75.7 s (181 s before, with the big five one by one). Each release keeps its stage clock in
  `~/.cache/wildshard/plan-artifacts/release-qa/times/vX.Y.Z.jsonl`: the train's stages, each production step and each
  page-release phase append one line when they end, and the merge-back's end writes `TIMES vX.Y.Z <minutes> min`. The
  runbook gives the production half as one command with the upload before the tag and the resume rule.
- FER2c, v0.1.108's hold: a newer validator replaced 27 indexes in R2, but cooked.wildshard.io kept the old verdict for a
  year (written `immutable`), so the prefill (which read the CDN) found none after a cook the worker called present. The
  prefill reads R2 with the cook keys, indexes are written for 60 s, and the 27 URLs were purged by hand.
- FER16: indexes written before FER2c still carried the year header, so the next validator move could strand a stale
  verdict again. `writeVersionedCook` now purges a replaced index's URL (`indexPurge.ts`, a token scoped to Cache Purge on
  wildshard.io: cook.env on the box through `wildshard-config cook-purge`, cf-cook-purge.env on the MacBook); with no token
  it logs the skip and the cook goes on. `cooked-restamp.mjs --indexes` moved the live indexes to the 60 s header and
  purged them. The cook hash is unchanged: none of this is in the job's closure.
- FER14 red (v0.1.108 held at staging go-live, PV22): cook-ahead cooked the newer green main 3d2379a4b at the same cook hash
  3594812326c4 under validator 5ccb4fc10e70 and replaced the verdict on 27 indexes mid-release; v0.1.108's page admits by
  451c57a41c3b and refused 26 of 27. Fix: an index keeps one admission row per validator (`verdict` stays the first, a
  re-judge adds `verdicts[revision]` and never replaces), and the page, the zone-table check, the worker's carry and the
  prefill admit by any row (`admissionRow`, `admittedRevisions` in cookedPackPaths). Guard: cook-ahead also skips while
  release.lock is held. The cook hash is unchanged.
- FER17 (Jake 23:31 and 23:33 Cancún: "ok keep going until it works"; "fix the release process to be stable, lean clean and
  fast"): `release-rehearsal.mjs <sha>` runs the release's own chain on a candidate with nothing published: the release fixes
  it must carry (`RELEASE-FIX <sha> <stage>: <why>` receipts), repo-kit's `--prepare --dry-run` (the exact notes and cut
  rules, 20 s), the candidate's `cook-prefill.mjs --check` against R2, the validator its page build stamps, and its
  `zone-table.mjs own` + `check` against the indexes the prefill would leave (each re-judge done in memory by the
  candidate's own `writeVersionedCook`, served by a loopback overlay of cooked.wildshard.io). 32 to 40 s a candidate.
  Cook-ahead rehearses each green main once; the timer and the train cut only a PASS (ALLOW_UNREHEARSED=1); a first cut
  dry-prepares its notes before the preflight; a rerun refuses a cut older than a fix for its held stage. Proof:
  51958dbd3a FAILs on fixes (lacks 14f72d0ad), 14f72d0ad PASSes (27 zones admit b57b81e3f3cc).
- FER18: a superseded cut is no release. v0.1.108 (superseded by v0.1.109, receipt 04:28 UTC) still counted as the newest
  cut: MA10 refused v0.1.109's cut as "waiting: v0.1.108 5ea7da71" and the timer read a cut 0 h old. `releaseDueFromRefs`
  takes the SUPERSEDED tags from the receipts: the clock reads the cut before (MA10 now: overdue, v0.1.107), the next
  version comes after both (`due.next`), and the train refuses to run a superseded tag. `release-due.mjs --supersede
  vX.Y.Z --by vX.Y.Z [--why <text>]` writes the receipt in one command.
- FER19: v0.1.109's local QA held on "Browser admission exceeded five minutes" behind eight browsers, mostly other lanes'
  agent-browser Chrome for Testing outside the ledger (agent-browser never passes the admission, so a reserve alone can't
  stop it). While release.lock is held, the release's own processes (WS_RELEASE_LOCK_PID) count only the ledger's
  browsers, and every other ledger launch leaves one slot free (`browserAdmits`, browser-usage.mjs). The preflight
  reports the slots from the release's side and refuses when the ledger holds them all. Also fixes main red from FER17:
  the notes dry prepare ran before the preflight; it now runs right after it, still before the cut.
- FER20: v0.1.110's rehearsal said 27 of 27 and staging refused 20 (06:14 UTC 12-01). Not a cache: the staging step
  restarted the box cook at 06:07:52 on staging's outgoing signed build, v0.1.108's 5ea7da71 (validator 451c, code from
  before 14f72d0ad), which re-judged the 20 indexes its validator did not admit and replaced each whole, dropping the b57b
  row cook-ahead had added; the cook restarted on 009e1f5f at 06:13:56 and put the rows back by 06:18 (the real check then
  passed 27 of 27). The rehearsal now reads what the check reads: after the prefill, staging's signed build re-judges what
  it does not admit with its own code and validator, then the candidate's box cook does; and the go-live check waits up to
  10 minutes (`--wait-admission=600`, staging and production) while every refusal is the validator's.
