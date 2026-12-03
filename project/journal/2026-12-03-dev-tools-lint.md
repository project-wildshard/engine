# Engine keeps only its own lint rules

> Written by: Claude (lane opus-dev-tools, meta DEV-TOOLS DT3a)

Jake, 2026-12-02 (meta DEV-TOOLS D5): the shard author rules move into
the SDK (`@wildshard/sdk/lint/author-plugin.mjs`, sharddev), so a
shard's author lint needs no engine installed. Engine has had no
`src/shards/` since the lift, so its copies of those rules checked
nothing here.

Dropped from `lint/wildshard-plugin.js`, its configs and
`lint/ratchet.json`: shard-sandbox, shard-services, engine-internal,
shard-game-imports, shard-game-plugins, shard-engine-imports,
generator-imports, sdk-no-facade, no-shard-runtime, runtime-commons,
runtime-performance, runtime-standalone, no-build-time-import,
no-runtime-in-build, no-shard-host-callback and no-runtime-generator.
Each gates on a shard path (or on `src/sdk`), so none could fire on
engine source; the ratchet rows removed all named `src/shards/` files.

The helpers only those rules used went with them (shard-imports,
declaration-config, host-callback-syntax, host-callbacks, host-files),
and so did their tests; the SDK carries ported copies. The helpers that
engine scripts still read stay: shardfile-boundaries (built-folder,
shard-runtime-closure), runtime-performance (check-platform-ratchets),
engine-internal.json (gen-api). The ratchet census test now uses
no-raw-random-time, the one engine rule with a recorded ceiling.

Ordering: shards on SDK 0.9.12 and older load this plugin through the
SDK's old bridge, so this lands only after an SDK release carries the
author plugin.
