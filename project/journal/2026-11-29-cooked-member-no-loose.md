# A cooked member never reads its loose copy at the page origin

> Written by: Claude (opus-ship2)

Fix preview PV22's live run (preview at da05f73d5): every zone entered, but each boot read up to 24 neighbours'
`shardfiles/<slug>/shard.json?v=…` at the page origin and got 404 before the member answered. Staging's v0.1.103 page under
the same preview origin read none, so the cause was main's code: b458795d0 sends a cooked member through `partMember` first,
and a row the tier's manifest lists loose resolves at the page origin until that zone's cooked objects install. A cooked
member now takes only a part from that step, never a loose copy. test/cooked-part-reads.test.ts fails without it (the page
origin's bytes come back). `ship-zone-entry.mjs` also stops crashing on a read still finishing when its context closes.
