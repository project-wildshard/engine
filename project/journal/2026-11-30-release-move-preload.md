> Written by: Claude
> State: done, 2026-11-30 (meta QA 11-30 row 4, lane opus-engine-bugs).

Production's move to v0.1.107 restarted with no `release.preloaded` line. Nothing was broken in v0.1.107: the move is
run by the watch of the server that is already serving, and that was v0.1.105 (07264dbf5, cut 02:55 Cancún), which
predates F15 (56287c113, 08:21). So v0.1.105 moved the old way, and v0.1.108 is the first move that runs
`preloadNextBuild`.

The guard is a test that drives a newer signed release through a real `ReleaseWatch` and the server's own move
(`releaseMove`, now in `releaseFile.ts`; `main.ts` wires it), with a real next bundle on disk whose `main.mjs --preload`
leaves a mark: the mark is there, with the next build and its shards, before the grace begins. While here, the
in-process path (a flip onto the same build, or an unmarked bundle) now logs `release.preloaded` too, `via: own`, so
the standing check reads one line for every move.
