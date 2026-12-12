# The page reads the rooms' upload by its hash, not by the pointer (lane pointer-guard)

> Written by: Claude (agent), lane pointer-guard.

v0.1.141's K6 held on Nalati while staging's API pointer named r16 (0.0.15, d4195a3dd675) and the signed staging release,
the rooms, named the pin r14 (0.0.13, c6f1978186bd). w3-cut flipped the pointer back to r14 and the cut went on. This lane
closes the gap so a pointer that differs from the rooms can't break a zone again.

## The cause path

Since v0.1.139 (updating-incident, 0245718a) a page whose rooms run another upload of a baked zone than the page baked
(the world word's `revisions`, NB2) follows them: it needs that upload's shard version to key the cooked index, and
`catalogueShardVersion` took it from the API's catalogue entry, from the channel pointer (`live` or `preview`) naming that
hash. So the page could follow the rooms only onto an upload some pointer named. When the rooms run an upload no pointer
names, the lookup answers nothing, the zone is marked behind and the updating card's recheck asks the same read, forever.
A pointer can name another upload than the rooms run: the pointer moves on the upload's commit, the rooms on its
activation notice, or a restart on the signed release; r16's notice never took, and a cut restarts the rooms on the pins.

One thing the evidence doesn't show: K6's Nalati leg (`train-v0.1.141-e486e7aa/staging-1/qualification/leg.json`) sat
on "loading" for 60 s with no modal or error card, and I could not see which hash the rooms' word named then (staging's
`/health` names no hashes). The pointer read is the one place the page depends on the pointer, so this fix removes the
dependency whatever the exact sequence was; it doesn't claim to prove K6's.

## The fix: version by hash

`catalogueShardVersion` (`placedCards.ts`) now reads `GET /api/catalogue/shards/<slug>/versions`: every upload the slug
holds, `{hash, shardVersion}` each (api-server QA-11-23-b row 47, `slug-versions.ts`), already live and answering the
three game origins with CORS (checked: play, staging, preview). It takes the row whose hash the rooms named. A list that
doesn't hold the hash is the answer (no pointer can name an upload the slug doesn't hold), so the recheck costs one read.
Only when the list is unreadable (an older or local API) does it fall back to the entry's pointers. The version still
only picks the index path; `cookedZone` checks the raw hash and the page's validator, so a wrong answer enters nothing.
Nalati's list is 2.7 KB, Pine's 4.5 KB; the cap is 512 KB.

The two reads share one `catalogueRead` (the card lookup uses it too), so the fetch and size rules live once.

## Why not the others

- The API not moving the pointer when the notice fails: the pointer is also the walk lanes' staging handle (Nalati r16
  stays uploaded for nalati-walk), the cook's outbox already retries an unacknowledged activation, and the `notified` a
  flip answers is the webhook, not the rooms. Gating the pointer would still leave the page wrong after any cut, which
  restarts the rooms on the pins while the pointers keep naming later uploads. That's api-server work with its own
  release; with the page reading by hash it's no longer needed for play.
- A release-now / production-pointers check for pointer ≠ rooms: nothing public says what the rooms run (staging's
  `/health` is on the tailnet and names no hashes), and the nearest proxy, pointer ≠ signed release, is the normal state
  after any upload since a cut. The dry run already prints it as `WARN unpinned <slug> rN` (pins-catchup); v0.1.141's
  printed Nalati r16. Another warning would say the same thing louder.

## Tests

`test/placed-content.test.ts`: the version read by hash with the pointers naming other uploads, the list without the
hash (no fallback asked), an unreadable, junk, other-slug or bad-version list (fallback to the pointers); and the follow
end to end, where staging's pointer names a later upload than the rooms run. Both new tests fail on the old
`placedCards.ts` ("no pointer names it ... expected undefined to be '0.2.0'") and pass on the new.
