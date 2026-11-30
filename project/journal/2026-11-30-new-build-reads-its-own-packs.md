# 2026-11-30 A new build reads its own packs

Meta odd-jobs 2026-11-30 row 8 (F15). production.json was signed at serial 59 for v0.1.105 (`07264dbf5`), but production's
`/health` stayed on `4373090d2` serial 58. Its journal said why, every look: `release.failed` "Cook object outside its shard
version: assets/pine-hollow/baked/far-impostor.png". The running server preloads the next release's packs before its countdown,
and it did so with its own reader. v0.1.104's `cookedObjectKey` knew only version-prefixed keys; v0.1.105's packs live in the
zone store (`shards/<slug>/common/<sha256>`, cook 1.33.0, J545). The pull had already fetched and checked the bundle
(`"already": true`). Staging hit the same wall and moved only on `admin.mjs restart staging`, whose startup boots the new
build with its own reader.

- `bundle.json` now carries `preload: 1`. The poller runs that bundle's `main.mjs --preload <slugs>`: the new build reads its
  own kept release's packs into the shared cache and exits before it opens a save, a port or a worker. An unmarked (older)
  bundle keeps the in-process read. A refusal still throws, so everyone plays on and the next look tries again.
- `admin.mjs restart production`: from the MacBook agents' key only (a workflow and the box gate refuse it), only with
  nobody seated, only when production.json is signed past the served serial; then it waits for `/health` to name the signed
  serial and build. The agents' sudo allowlist already held `systemctl restart wildshard-server@production`.

The fix lives in the running server, so it protects a move only once a build carrying it is live: v0.1.105 itself still needs
the restart.

Local proof: this tree's bundle, built as `07264dbf5`, beside production's signed serial 59 file, `main.mjs --preload
pine-hollow,sunscar-dunes,driftwood-isle` read 12 cooked files (16.7 MB) from packs.wildshard.io, refused 0, exit 0.

Guards: `test/release-next-build-preload.test.ts` (fails on the old `main.ts`), `test/admin-cli.test.mjs`.
