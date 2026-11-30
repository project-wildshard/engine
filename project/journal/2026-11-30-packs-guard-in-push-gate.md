# 2026-11-30 The packs guard runs in the push gate

Meta RETIRE-PACKS-BUCKET RP16. 458d77a0f named the retired packs origin and reached main red: the push gate runs
only the Vitest files related to what a push changes, and `test/packs-retired.test.ts` relates to nothing, so the
guard ran only in hosted CI. The red held the v0.1.107 release.

The guard's grep and verdict moved to `src/scripts/packs-retired.ts`, a plain Node script (one `git grep`, about
0.3 s). `.githooks/push-checks.mjs` runs it as the static check `check:packs-retired` on every push, code and
docs-only alike, so known-red tolerance never applies to it. The test imports the same functions and now also
asserts the gate holds the check. api-server, sharddev and shard-format needed no change: their push gate is the
full `pnpm check`, whose `pnpm test` already includes their copy of the guard.
