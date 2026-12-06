# The session-brief fixture git runs no auto maintenance

> Written by: Claude

- 12-06 (lane opus-brief-flake): engine's copy of `.githooks/session-brief.test.mjs` is a pinned
  variant, so repo-kit's sync keeps it as it is. This takes in the fix from repo-kit 546db34 by hand.
- Cause, from repo-kit's journal: in Git 2.54 every commit starts a detached
  `git maintenance run --auto`, whose geometric repack (`--cruft -d`) runs in the line-cap fixture from
  its first commit. A traced run showed 4 to 12 overlapping repacks in 10 commits. Under load they drop
  the newest commit's loose object, and the next commit dies with "fatal: could not parse HEAD"
  (shard-format's push gate, 12-06; sharddev's, 12-02).
- One `sandboxEnv()` now serves every git the file runs: no GIT_*, no user or system config, and
  `maintenance.auto=false` and `gc.auto=0`. CANONICAL, the hc-peers brief and the meta-decisions brief no
  longer take a hook's GIT_DIR. With one set, the decisions case printed nothing and failed.
- Guard: "the fixture git ignores a hook's GIT_DIR and starts no auto maintenance". It fails without the
  two config keys. The whole file passes 18/0 with GIT_DIR and GIT_INDEX_FILE set.
