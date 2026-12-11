# Zone entry on a slow network: wait for the zone files

> Written by: Claude (agent), lane page-entry.

## "Discovery of … answered 404"

The staging walk of 2026-12-11 (shard-nalati `project/journal/2026-12-11-nalati-walk.md`) lost two of five entries to
"Something broke · Discovery of <zone> answered 404", beside "Packs book unavailable (404)", on a network where API reads took
up to 9.6 s.

Why: a release page is zoneless (PV3): it holds no zone file, and every zone's discovery, manifests and parts resolve through
the cooked index the page reads at boot (`learnCookedZones`, PV4). That read was put "beside the placement read and on its
deadline", the 3 s `PLACED_DEADLINE_MS` the title needs to paint. Past it the boot went on to the spawn download, and a zone
whose index had not arrived had no cooked rows: `spawnSelection` took the build's boot bank rows and `readDiscovery` read
`/shardfiles/<slug>/discovery.json` on the page's own origin. Those are the build's paths, and a zoneless build dropped them.
Nothing between noticed because every fast network beats 3 s. The "fallback" is no fallback on purpose: it is the path a page
without a zone table (the dev server, `wildshard dev`, a tool's one-cell world) still uses, where the files are its own.

Fix: the title keeps its 3 s. An entry (`entry.ts` `zoneFiles`, before the spawn download) waits for the table's read itself,
named on the card as a "World files" wait, up to `ENTRY_ZONES_DEADLINE_MS` (90 s). `learnCookedZones` now reads a zone again
after 1, 3 and 8 s when the network failed it (a dropped connection, a 5xx, a 429), and only an answer that says no (a 404,
another cook's index, junk) counts as `missing`, which keeps raising PV11's "Wildshard was updated" card; a network failure no
longer claims the game was updated. A late or failed read lands on the title with the drop modal: `ZONE-FILES`, "<Zone>'s files
are taking too long to arrive. Check your connection and try again.", and Retry. A missing zone stops the boot and leaves
PV11's card up. `test/entry-zone-files.test.ts` holds the index past the old 3 s and enters.
