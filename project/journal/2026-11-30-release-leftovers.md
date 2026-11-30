# Release leftovers after v0.1.105 (meta odd jobs 11-30 rows 10 to 12)

- Row 10: `src/scripts/release.sh vX.Y.Z --merge-back`, the documented
  last step, died with "Unknown option" because the wrapper sent
  everything to release-train.ts. It now hands repo-kit's four phases
  to `../repo-kit/release.sh`, found through the git common dir so a
  worktree finds it too. test/release-sh.test.ts runs the real wrapper
  against stubs.
- Row 11: v0.1.105's production go-live took 865 s against the page
  step's 180 s budget, all of it watching the npm latest publish it
  had just dispatched. Go-live now calls npmStart (read latest, reuse
  or dispatch publish_final, record the run in the phase state) and
  returns. The proof row 90 added still runs, later: `release.sh
  vX.Y.Z --merge-back` ends with npm-final.mjs, which waits for that
  run and fails until npm latest names the tag.
