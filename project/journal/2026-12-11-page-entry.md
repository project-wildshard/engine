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

Verified (MacBook, one headless Chromium): a zoneless preview build of v0.1.139 plus this fix, with staging's zone table, read
staging's live cooked files (the bucket's CORS names only the game origins, so the run added an allow-origin header for the
loopback page; the local build's validator revision differed from staging's, so the run stamped staging's, 2031a402, into the
page). Throttled over CDP (600 ms RTT, 8 Mbit/s) with every cooked `index.json` held 5 s: Signal Dunes entered in 49 s and
Driftwood in 82 s, the card naming "World files" for 7 s each, no page-origin 404. With the bucket refusing every read (no CORS
header) the page lands on the title: "Couldn't load Signal Dunes · CODE ZONE-FILES · Retry", and no "updated" card.

## Pine's 8-minute load: one part read 40 times

The coordinator's HA24 phone proof saw Pine Hollow on staging load for 8 minutes on the Simulator and die. Not the 3 s deadline:
on this MacBook's network, unthrottled, staging's Pine reached 986 of 1043 files in 72 s and then took over three minutes for
the last 57 (about one file every 5 s); the card's START row read "394 files · 409.4 MB over the network" for a 94.7 MB download.
A request log shows why: the cooked part `acfb04a6….pack.br` (9.17 MB) was fetched about 40 times, each a full 200, each slower
than the last (4.6 s to 89 s) as they shared the link. The spawn download's own loose rows that are cooked members read their
part once per row (`readCookedResponse(…, ports.fetch(member.part))`): the page's member reads got a shared read in QA 11-28
row 2 (b458795d0), the download loop did not. Now it uses the same `sharedCookedMember` (one read per part, kept 16 MiB), its
fetch no one reader's signal. `test/cooked-part-reads.test.ts` fails on the old loop (six rows, six fetches) and passes now.

## "Terrain seams · 0 batches": what it waits on

Not fixed outright; the finding, with evidence. The line (`session.ts` 508) stays up through four waits in a row: the road's
strip book and every block it names, fetched at once from the page's origin (`readGridStripsOrSeeds`; on Pine about a dozen
`grid-strip-mesh-*.bin` of 0.5 to 1.5 MB), the seam plans when no compiled strips match, native generation (it counts a batch
only after a 12 ms slice, so seeded or compiled roads count none), and then the road grain and sign workers
(`roadGrainPreparation.ts`, `roadSignPreparation.ts`), each with a 30 s deadline started when the worker is created. None of the
fetches is a named wait or reports bytes, so the card says "0 batches" with nothing moving.

It is tied to slow fetches through the workers. The staging walk's stalled row read "World assembly · Terrain seams · 0 batches
28.6 s" beside "worker grain uses original painting: worker deadline" and the same for signs: the step sat out the workers' 30 s.
The staging Pine request log shows why a worker can be that late: the two worker scripts (7 and 8 KB) waited 6.9 s for their
first byte, queued behind the strip meshes and the cooked part's repeated 9 MB reads; on a slower link that queue passes 30 s.
Throttled locally (600 ms RTT, 8 Mbit/s, no part repeats on Dunes or Driftwood) World assembly took 4 to 9 s and no worker missed
its deadline. The part fix above takes the largest load off that queue. The 186 s on "Joining the world": on a fresh device
the page asks the Name before it joins (`askNameToJoin`), and a headless run that does not answer sits there for good (this
lane's staging probe did, screenshot in its scratch); the walk's own case also had socket closes, not established either way.

Plan note (follow-up rows for the loading plan, not built here):
- road workers: start each worker's deadline once its script has answered (or preload both scripts with the boot modules), so
  a slow script is not counted as a worker fault;
- name the road's strip, shape and plan reads as waits with their bytes on the card ("Road strips · 3.2 of 9.8 MB");
- fetch the strip blocks a few at a time rather than all at once beside the spawn download.
