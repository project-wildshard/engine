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

Second fix forward (v0.1.145 held at cook prefill): proof-stranger r3 (0.0.3, format 0.101) is live on the catalogue
but has no engine pin, no grid cell and no production-catalogue row. My 27-head replay never saw it, and cook prefill
refused it: "Encounter fixture.dragon.fight: no world/waypoints respawn post names it". Uploads are frozen during the
train, so the engine reads the old field again for such files. A fight a post names still retries at the post. A fight
no post names keeps its row's own `respawn` when that field is a pose. Only a fight with neither is refused. The D
step's deletion of the engine read waits until no live original names the field, not just no pin or production head.
Proof: release-prod-play's player over every live, staging and preview head the API serves (29, proof-stranger
included) advanced all 29 by 600 room ticks on this tree.
