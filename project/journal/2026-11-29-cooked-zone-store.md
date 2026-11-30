# 2026-11-29 Cooked files move to one store per zone (CK2, CK3, CK4)

Meta CACHE-FRIENDLY-COOK-BUCKET, Jake's J545 (board option C). On 11-28 a cook bump from 1.19.0 to 1.21.0 changed
0.92 MB of Pine Hollow's bytes and the phone downloaded 92.4 MB: every cook output lived under
`shards/<slug>/<shardVersion>/cooks/<cookVersion>/`, so a new cook version was a new address for every unchanged part.

Now every file the cook writes, the shardfile's and the cook's own, goes to `shards/<slug>/common/<sha256><ext>`. Only
the index keeps `shards/<slug>/<shardVersion>/cooks/<cookVersion>/<cookHash>/index.json`. A cook bump or a republish of
the zone keeps every unchanged file's address; zones share nothing, so a take-down or a prune touches one zone only
(Jake picked that over a bucket-root pool). Two page paths with the same bytes share one object.

CK4 first: `cookedObjectKey` (every page, room and script reader resolves through it) and the zone-table go-live check
accept the zone store as well as PV24's two per-version prefixes, and refuse another zone's key or a non-content name in
the store. Old indexes keep working, so a rollback to cook 1.21.0 still enters.

CK2 bumps the cook to 1.22.0 (golden digest unchanged: same bytes, new keys). The cook's own JSON and maps under the
zone store are content-named now, so `objectHeaders` marks them immutable too. Each phone downloads its zones once
more at the move; after that a cook bump costs only the changed bytes.

CK3 is the guard: a made-up two-file zone published under two cook versions and two shard versions keeps every key,
and no key carries a cook or shard version.
