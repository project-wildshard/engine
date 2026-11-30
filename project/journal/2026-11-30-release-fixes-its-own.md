# A release fixes its own problems

> Written by: Claude (lane opus-oj-release, 2026-11-30)

v0.1.105's release lanes wrote five rows and four follow-ups into meta's odd jobs for problems the release itself hit:
the held staging signing, production not following, the merge-back command, npm latest's wait and stale release
branches. Jake, on the first of them: "Whatever the fuck this, it should not be an odd jobs plan row. it should just be
fucking done as part of the staging release etc."

The rows came from a rule, not a script: meta's AGENTS.md told a Sonnet lane to log a fix row on a red and stop, and a
release has no owner plan, so the row landed in odd jobs. Now a release lane hands the red to the Opus session that
started it, which fixes it and resumes the same release; the story goes in the receipt and commit bodies. The two
checks that only a later release could prove (production moves with no restart; the merge-back prunes and waits for
npm latest) became standing checks in `docs/server-release.md` "Every release", run by every release. Meta's plan gate
refuses a new odd-jobs row that names a release, so it doesn't come back.
