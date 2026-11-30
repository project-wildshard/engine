# 2026-11-30 The signer reads the zone store

Meta odd-jobs row 5 (F15). v0.1.105 held at staging signing on "index.json maps no
/assets/spawn/server-pine-hollow-b3d4730fe8701aea.json". `cookedServerReady` in `src/scripts/server-release/publish.mjs`
took only a server pack index key under `shards/<slug>/<shardVersion>/`, but since CK2 (J545) the cook stores every file once
in its zone's store, `shards/<slug>/common/<sha256><ext>`. The room (serverFolder.ts, through `cookedObjectKey`) and the page
release (zone-table.mjs) already read that layout through `cookedKeyOwned`; the signer was the one copy left behind.

The signer now carries a written-out `cookedKeyOwned` (cookedPackPaths.ts imports an extensionless module that plain node
cannot load), so it takes the zone store and PV24's per-version keys and still refuses another zone's key, a name that is not
a content hash, another shard version or another cook version. The rest of the release path was swept: production-packs.mjs
reads only the versioned index key, which did not move, and cook-retention already spares the zone store (CK6).

Against cooked.wildshard.io at cook 1.33.0 and release/v0.1.105's 27 pins: 27 of 27 ready, where the old check passed 0.

Guard: `test/server-release-ci.test.ts` F15, which fails on the old check and holds the signer's copy to the cook's rule.
