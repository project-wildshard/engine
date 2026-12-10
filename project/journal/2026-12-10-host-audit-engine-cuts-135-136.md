# HOST-AUDIT: v0.1.135 superseded, v0.1.136 live

Lane ha-engine, 2026-12-10. Release hours waived by Jake
(HD43, meta 2f00e3c40: "keep releasing over night").

- v0.1.135 cut from 6a935e64c (68 commits). Staging went live
  (rooms/201, QA and J451 passed) and npm next published, but
  server-release's production play refused it: nalati-grasslands'
  production head r13 had no day clock (4ddcd888b had dropped the
  forest weather clock). Fix 32ab01c01 restored it.
- The v0.1.135 train was stopped before its merge-back and its lock
  dropped. v0.1.135 is recorded SUPERSEDED by v0.1.136 (FER18): it
  counts as no release.
- The next train refused twice, both by design:
  - "Merge the last release tag into main first": the tag was never
    merged back. 97d0d99a5 does the kit's merge by hand (CHANGELOG
    and the version only); the kit's own --merge-back would also
    have moved npm latest to 0.1.135.
  - "No eligible green main CI contains the previous release": the
    train waited for 97d0d99a5's full CI.
- v0.1.136 cut from 97d0d99a5 (72 commits: v0.1.135's plus the fix).
  One HOLD in staging ("Could not run gh release", a 30 s gh timeout
  with no stderr); a rerun resumed and passed. Production play passed;
  production and staging serve v0.1.136 (47098358); npm latest
  published at 14:33Z (run 48568980194).
- Lessons:
  - a deletion has to clear production heads as well as pins;
  - stopping a train after its tag leaves a merge-back and a
    supersede for the next cut to do.
