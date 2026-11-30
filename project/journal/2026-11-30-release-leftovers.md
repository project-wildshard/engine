# Release leftovers after v0.1.105 (meta odd jobs 11-30 rows 10 to 12)

- Row 10: `src/scripts/release.sh vX.Y.Z --merge-back`, the documented
  last step, died with "Unknown option" because the wrapper sent
  everything to release-train.ts. It now hands repo-kit's four phases
  to `../repo-kit/release.sh`, found through the git common dir so a
  worktree finds it too. test/release-sh.test.ts runs the real wrapper
  against stubs.
