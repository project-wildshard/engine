# HOST-AUDIT HA12: the forest page's floor cover, deleted (lane w4-renderer-2)

Built ahead, held: this lands only once Pine's `floor` build is its pin and production head.

The forest page drew its own floor cover: a `ground` member naming an appearance book, a `world/floor.json` layout and
six kinds, prepared as a field (`ForestGround`) and placed through a celled culler that kept to the trees' tile ring.
Format 0.112 let the page leave `ground` out, and Pine's `floor` switch places the same plants as `world/scenes` rows
(owned models, mapped surfaces, celled instanced placements). Once that build is pinned, nothing names the field.

So the field goes: `forestGround.ts`, its inputs reader and their test; the page's ground placement and the
`groundPlacementMatrix` it composed; the floor's share of the trees' residency (the trunk colliders keep theirs). The
lanterns now read only their own `appearance`. A page that still names a `ground` is refused by name before it loads,
so the engine typechecks on format 0.112 (which still types the member) and on the format delete that drops it.

Landed 2026-12-13 by lane ha12, once Pine r33 (floor on, 5a7e5855) was both the pin (1c68e5f2e) and the production head.
Rule 11 now means every head the API serves, not only the grid's: the catalogue's live and preview heads, each channel's
raw and migrated hashes, and the three channel catalogues gave 31 distinct heads (the 27 grid zones, Driftwood's r25 on
staging and preview, proof-stranger r3 and its migrated form, script-demo r5). On this tree each one advanced 600 room
ticks, and a scan of every restored file found one forest page on all of them (Pine r33's) and no `ground` in it, nor a
`world/floor.json`. Pine r31 ran as the control: the scan finds its ground and its floor file. The first scan also
flagged r33's `shard.json`, but that was the file's embedded JSON schema, which still lists the member; the scan now
skips `jsonSchema`. floor-play's `tileForestPageWorld` branch for a page with its own ground went too: every page tiles
its celled floor placements now, and the test that pinned the old branch is gone.
