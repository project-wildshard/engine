# A cached cooked index is read again for its admission row

> Written by: Claude (opus-wasm-server), 2026-12-07.

v0.1.127's staging go-live held twice on candidate QA: K1 (old cache,
Chromium) and K2 (return visit, WebKit) never reached play, and K2 opened
an error card. K3 to K6, which start without a kept profile, passed.

The K2 page asked the page origin for `/shardfiles/<slug>/discovery.json`
of 20 zones and for its packs book, all 404. Those reads go to the cook
only once a zone is admitted. Every zone's index on cooked.wildshard.io
held the new validator's row (4a47f59f), added by today's re-judge
under the same key. But the service worker answers an index from its
cache first (CK7, CK12): a v0.1.126 visit had cached each index before
the re-judge, so the v0.1.127 page read copies without its row and
refused the zones (FER14 admission).

`cookedZone` now reads an index once more when it lacks this page's row,
past every cache: a query no cache holds yet (`?admission=<validator>`)
and `cache: 'no-cache'`. Old service workers miss it too, since their
cache match keeps the search. A fresh row still costs one read.

Guard: `test/cooked-zones.test.ts`, a stale index with a fresh copy
behind the query is admitted by its fresh row; a fresh index is read
once.
