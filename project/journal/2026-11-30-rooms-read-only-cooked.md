# 2026-11-30 Rooms read only the cooked store

Meta RETIRE-PACKS-BUCKET RP5 (J555). A room read its shard's server pack one of two ways, chosen by `ROOMS_VERSIONED_COOK`:
the build's book and `index/<build>/<hash>.json` at `PACK_ORIGIN` (the packs bucket), or the cooked index at the signed
release's cook on `cooked.wildshard.io`. Both channels have run the second since v0.1.101.

Now the second is the only one. `roomPacks` and the cell worker always read the cook index the release names, at
`PACK_ORIGIN`, and the road's book comes from there too; a release with no cook throws "The release names no cook", so no
room rolls back to v0.1.100 or older. The switch is gone from `wildshard-config`, which also drops the one-time move of the
old placement address and now prints the channel's `PACK_ORIGIN` from its .env in `show` (RP12 reads it).

On the box, `setup-state.mjs prefill` writes `PACK_ORIGIN=https://cooked.wildshard.io` into a blank row and moves an exact
packs-CDN row there (with or without its slash), as PC3 moved the Worker's; `setup.sh` restarts a channel whose row moved.
`replica.mjs` and the live-release tools (`mmo-bots`, `wire-pair`, `cell-mem-bench`) read the cooked store.

Local worlds: `server-origin.mjs` now also lays each shard's pack out as the cook publishes it, under one made-up cook
(`src/scripts/rig-cook.mjs`), and every rig that signs its own release (`online-rig`, `dev-world`, `doctor-proof`,
`room-deploy`, `room-soak`, the herd soak) names that cook with `rigRelease`.

Proof: `room-soak.mjs` on the built server against a cooked-layout origin from `server-origin.mjs`: two bot clients in
Driftwood for 45 s, 4 two-player windows, 60 ticks a second, no drops; the room logged `road.pack` source cooked (96
strips) and `cell.pack` read from the cook index. vps, placement (SA47 now against the cooked index), pack-crossing and
origin-grid tests pass.
