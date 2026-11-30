# 2026-11-30 A guard for the retiring packs bucket

Meta RETIRE-PACKS-BUCKET RP1 (J555). `wildshard-packs` holds 476 GB that nothing new should write or read; the plan
moves every reader and writer to `wildshard-cooked` and then deletes the bucket. Before any of that, a guard:
`test/packs-retired.test.ts` greps every tracked file (not `project/` history, not the ask records) for the bucket's
name, `packs.wildshard.io`, `R2_PACKS` and `R2_BUCKET_PACKS`, and holds each hit to `test/packs-retired.allow.json`.
A new file or a higher count fails; a lower count fails too until the list is lowered, so the list only ever shrinks.
Every later row of the plan deletes its own entries; at RP10 the list is empty. The same test lands in api-server,
sharddev and shard-format, each with its own list.
