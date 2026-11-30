# 2026-11-29 The worker answers cooked files from its cache first (CK7)

Meta CACHE-FRIENDLY-COOK-BUCKET CK7 (J545). `cookedRead` went to the network for every `/shards/` read and used its
`ws-cooked-v1` copy only offline. WebKit's HTTP cache drops big parts, so Jake's 81 s Pine Hollow return visit on 11-28
downloaded 92.4 MB again, most of it files the worker already held.

Now a key named by its bytes answers from the cache with no fetch: a zone-store file (`shards/<slug>/common/<sha256>…`, CK2),
PV24's content-named `common/` copy, and a versioned index (its key carries the cook hash; CK1 made it immutable). A cook's
other output under `cooks/<version>/` stays network first; the page still checks member hashes.

The cache needs a floor, not a cap. Once a zone's current index (the one the baked zone table names) is held, the worker
drops that zone's older indexes and every file no kept index names. Another zone's files, and a zone whose current index it
has not read yet, stay. One unreadable index leaves everything. The zone table bounds what is held, so no byte cap went into
`budgets/caps.json`; iOS may still clear a site's storage after seven days unused, which is outside our reach.
