# Titan law test split, Pine in the height-patch register

Lane f114, after the 0.115 land (4ef2361ad). Main's CI went red on two
units, neither a code break:

- `encounter-brain-titan-law-brain.test.ts` ran 68 s on CI with its
  three brain plays (unbroken, saved in phase II, saved in phase III) in
  one file. It had been amber since 12-14, so the J295 streak turned it
  red. The saved runs are now their own files (`-save-2`, `-save-3`),
  each one play against the old side, well under the 60 s budget.
- `host-register-feed.test.ts`: the pinned Pine build now reaches
  `heightPatch.ts` (HeightPatch, HeightPatchOpts), so the register's
  users gain `pine-hollow`. Fed with `host-ruler.mjs --products out/*
  --feed` after `pnpm pins`, the same way the Pine r35 and Nalati r24
  pins were fed.

The next run (2bf2593d7) went red on the same budget for
`encounter-brain-titan-law-wipe.test.ts` (70 s: the wipe pilot and the
deliberate break). The break is now its own file (`-break`).
`encounter-brain-timed-world.test.ts` (nal-fights, one helper call)
read amber at 73 s; it is one test and is left to its lane.
