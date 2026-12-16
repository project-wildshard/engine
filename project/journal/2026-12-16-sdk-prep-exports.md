# Export armsSlots and worldSenses for the sdk (sdk-prep)

Two lanes left the sdk an export each. ha14/ha14-2: Nalati's four
headless fixtures still read `held/slots.json` by name; with `arms` on
the slots come from `items.arms`, so they should read through
`readHeldSlots` (arms first, the file as fallback). ha20-2: Nalati's
`stealth-journey` imports `worldSenses.ts` by the engine package's path
because nothing exports `hostWorldSenses`.

The sdk's shard-test facades (SHARD-COMPAT SI6) re-export an engine
subpath, and the package exported neither module, so the engine goes
first: two export lines, as f114 did for openArenaBrain. The test
`sdk-prep-exports.test.ts` was red first (not exported). The sdk's two
facades are on sharddev `plan/sdk-prep` and need this in the engine
release the next sdk pins.
