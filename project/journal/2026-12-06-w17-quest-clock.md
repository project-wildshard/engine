# W17 quest clock restart, 12-06 (lane opus-wasm-core)

WASM-HOST H13: Pine's dawn director moved from the v0 stage director
to a numeric v2 module (shard-pine-hollow 6571339). A pre-port in-page
save then failed to restore the world quest owner: nativeComposition's
'clock' part threw ScriptStateMismatchError, and H7's restart covers
quest book parts only. The part now keeps the fresh lane it built at
its declared start (W17); every other part restores its own bytes, and
any other refusal still refuses. Pinned by
`test/quest-clock-restart.test.ts` on the Pine pin; found by Pine's ci21
case "an existing native quest envelope retains its exact bytes".
