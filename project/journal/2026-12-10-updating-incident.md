# Every zone uploaded after the cut sat on "is updating"

> Written by: Claude (agent), lane updating-incident.

The Nalati lane's staging walk (r16) never got in: the page reloaded with "rooms ahead: nalati-grasslands runs d4195a3dd675" and
then sat on "Nalati Grasslands is updating" for good, and its log named six zones "behind the rooms". Not Nalati's bytes: every
baked zone uploaded after v0.1.138's cut. And not only staging: production's rooms had taken five uploads since its go-live
(Driftwood r20 23:28Z, Dunes r16 01:15Z, Nine Dragon r19 01:23Z, Far Reach r16 01:25Z, Pine r26 02:47Z; the cook log shows each
cooked and activated, `production-pointers.mjs --check` lists them owed), so a player entering any of those five on
play.wildshard.io got the same card. Production Nalati is still on its pin (r14) and unaffected. Production is humans only (J205),
so this was read from the API, the cook log and `/health`, never by entering.

Why: the rooms name each zone's upload hash in the world word (NB2), and the page follows a baked zone by the cooked index of that
upload, keyed by the zone table's cook and the upload's shard version. The version came only from the signed placement file's row,
and that file names only the cells the baked grid lacks (api-server `placementCells`). So a baked zone's upload after the cut had no
version, `cookContent` gave up, and the zone was marked behind; the updating card's recheck asks the same read, so it never clears.
The row-only version came in with 10e6f8da7 (v0.1.101, the versioned pack store); before it a page read
`index/<build>/<hash>.json` by hash alone. Nothing between noticed because the follow tests stub `content`.

Fix: `catalogueShardVersion` (`placedCards.ts`) reads the slug's API catalogue entry, which the page already reads for cards and
which answers the game origins with CORS, and takes the version from the channel pointer (`live` or `preview`) naming that hash.
The version only picks the index's path; `cookedZone` still checks the index's raw hash and this page's validator. The cooked
indexes for all six uploads exist at cook 1.42.0 and admit v0.1.138's validator, so a page with this fix follows each of them.

It reaches players only in a page release: there is no non-release way to put production's rooms back on the pins (an
activation is per upload, a pointer flip does not re-activate, and `admin.mjs restart production` refuses at the same signed
serial). Landing the five uploads' pins and cutting would also do it, without the code; the fix stops the next upload doing it again.

The two first loads that stalled at "World assembly · Terrain seams · 0 batches" are not explained here.
