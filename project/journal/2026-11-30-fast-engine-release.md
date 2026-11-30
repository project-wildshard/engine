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
