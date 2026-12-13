# HA29's engine half: an encounter's own `respawn` is no longer read (lane ha29-zones)

Brasscap r22 (31d875c94) was the last engine pin whose encounter named `respawn`. Every one of the 27 pinned heads,
which are also the 27 production heads, now writes its fights' `world/waypoints` respawn posts. So `postedEncounters`
drops its `namesOwn` branch. Each encounter retries at the post naming it, a row's own `respawn` is ignored, and an
encounter that no post names is refused by name. The format half (the field, its deprecation row,
`ha29-spawn-posts` writing only the start post) goes in the bundled format release.

The test worlds that built encounter rows with `respawn` now write the posts. `test/fixtures/encounterPosts.ts` gives
them the start post at the spawn and one post per fight. The frozen gameplay slice gets its `world/waypoints` the way
the format's repair writes it, with section hashes and sizes refreshed. The frozen SDK worker's pin still hashes the
old rows, so `workerFolder.ts` puts the old `respawn` back for its hash only, like its other format shims.
`corpus/mesa` is re-exported from shard-brasscap a17ad30 (0.5.24, the r22 build). `corpus-export.mjs` now reads sdk
0.10's `out/<slug>/`, with the older `public/shardfiles/<slug>/` as the fallback.

Proof: the encounter tests and every test on the slice or the mesa corpus pass (50 files, 165 tests).
`release-prod-play.ts` on this tree advanced all 27 production heads 600 room ticks.

Fix forward (main red on 9ec3fc390, CI tests (7)): `test/pin-local.test.ts` admits a stored Brasscap product from
`test/fixtures/pin-local-mesa.tar.br`, an old build whose wyrm still named `respawn` and carried no posts. My related-test
grep missed it (it names neither the slice nor the corpus). The fixture now holds the wyrm's post the way the format
repair writes it: `sections/world/waypoints.json` added, the encounter row without `respawn`, both section rows,
`build.sourceHash` and validation.json's `indexHash` recomputed, all canonical JSON. The source hash is computed with
the format's own `writtenSourceBytes`, which reproduces the old declared hash on the old bytes.
