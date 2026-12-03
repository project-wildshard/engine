# The dead graph law goes (lane opus-dev-tools, meta DEV-TOOLS DT2)

Jake ruled the graph law retired (DEV-TOOLS D4): the side law covers the sides. It had been checking nothing since the
lean layout: `check-graph.mjs` sorted files by `src/{engine,game,sdk,sharddev,commons}/` and `src/shards/<slug>/`, none
of which exist, so `--source-only` printed "0 layer pairs" and called every recorded pair gone. A law that counts
nothing still reads as protection in `test:checks`, which is worse than no law.

The plan said to keep the graph functions beside `generated-files.mjs`. Following the callers instead: nothing runs or
imports `generated-files.mjs` (no script, hook, workflow or test), so it went too, and `generated-policy.mjs` shrank to
the three exports `gen-api.mjs` reads. `sim-in-runtime.mjs` scanned `src/shards/`, engine has none, and its only
caller was check-graph, so it went with its test and its ratchet keys.

The ENGINE-MOVE-CLEANUP PG2 sweep: allowances and debt rows for files that left with sharddev (`src/sharddev/dist`,
the bake files, `src/commons/practiceCourse.ts`), conditions that guarded those folders, and comments that named a
moved file now name its real path. What still says `src/sharddev/` is a real path in the sharddev repo
(`packages/sdk/src/sharddev/...`, `packages/dev/src/sharddev/devClient.ts`) or a verbatim quote of the frozen
HOST-BAR source in `lint/host-register.json`, whose row count the reader checks. `lint/wildshard-plugin.js` waits for
DT3a, which moves its shard rules to the SDK.

gen-api's GAME, SDK, SHARDDEV and COMMONS pages were dead: `apiSurface` only reads a package whose `package.json`
exists, and today that is only format. Rendering them would have thrown on an undefined index (and SHARDDEV called an
`authoringGuide` nobody imports). ENGINE's page is now conditional like FORMAT's.

`docs/laws.md` lists each live law with its enforcer and its automatic caller, so the next dead one is easy to spot:
a law whose caller line is empty.
