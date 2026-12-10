# The merge-back is green by its parent

> Written by: Claude (release-merge-green), 2026-12-10.

Jake, HOST-AUDIT speed: "less waiting on CI". After every release the
kit merges the tag back into main, and that merge commit has no CI run.
The next cut needs a green main run on a commit that descends from the
last tag, so it waited 15 to 20 minutes for CI on a commit whose tree is
its main-side parent's plus the release's version and notes. v0.1.136's
merge a09b1d7d5 sat over green 61ad30f7d for exactly that.

Now a merge-back counts as its parent's run, read from git by content:
two parents, the second is the commit the tag `vX` names (a release-only
stamp over its cut), and the diff against the first is CHANGELOG.md with
lines added only plus package.json's `version` alone. The cut is the
merge-back commit; the proof is the parent's run. I chose the merge-back
itself over "green parent plus the merge" because the cut has to contain
the last tag (the train's `ancestor(previous, cut)` check, and the next
changelog is built on the stamped one); the tree is still a green tree
plus those two files.

Touched four readers, because a cut with no run of its own would
otherwise fall back to a full release CI and a full tag gate, and the
speed-up would just move: `release-now.mjs` (eligibleGreen),
`release-train.ts` (source pick, START receipt names both commits),
`ci-selection.mjs` (the release branch's docs-lane reuse) and
`release-gate.mjs` hostedReleaseProof. Guard: src/test/merge-back-green.test.mjs
(real git: only-notes-and-version yes; stray file, edited changelog,
extra package field, no tag, wrong tag, plain commit no; red parent no;
tag-push proof at the parent's run).

Codex read-only review, round 1, found what I had missed: npm-publish's
depth-2 checkout could not see the merge-back whole (now depth 4, the tag
check relaxed only when shallow); a green parent must not cover a
merge-back whose own run failed (vetoed in all four readers, and the
cut's own green run is tried first); a chmod-only change passes a
numstat diff (now `diff --raw`, mode and status checked); the tag
side's cut must be in the parent's history; and repo-kit's own cut check
skips a `--from` with no exact-SHA run, taking its all-workflows test with
it (the train now runs that test on the parent, `mainWorkflowRefusal`).
repo-kit itself is untouched: a merge-back cut passes it only while no
green descendant exists, which is exactly when release-now offers one.
