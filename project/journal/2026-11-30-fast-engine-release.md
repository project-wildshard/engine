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
