# 2026-12-10: camps stand after their row, fights retry at their post (HOST-AUDIT Wave 2, lane w2-driftwood)

> Written by: Claude (w2-driftwood). State: on `plan/w2-driftwood` (based on `plan/w2-pine`, which owns
> `creatureCamps.ts` first), for Wave 2's land window; reads format 0.110 fields loosely so it builds on the 0.109 pin.

Two readers the island's Z step needed.

**`camps[].standsAfter`** (format `plan/w2-format-pine`). `campedShard` stood every camp body before the authored rows.
Creation order is step order, so a port whose old rows made one row first (the island's Captain, then its herds) drifted:
herd 6's five-boar brawl lost a blow at fight tick 2436 (15 old, 14 new, linked engine). `campRoster` now stands each
camp's bodies right after the row it names, and the rest before every row as since 0.100; in each place they keep name
order, so Pine's order is unchanged. A row it can't find is refused by name. With the island's herds standing after the
Captain, the old rows and the camps play the same 3240 ticks (proof tape, 1200-tick walk, 1800-tick herd 6 fight): every
body, the player, every blow (15 and 15).

**An encounter's `respawn` is optional** (format `plan/w2-format-driftwood`). `postedEncounters` fills a missing one from
the `world/waypoints` respawn post naming the encounter (the post the `ha29-spawn-posts` repair writes from that
`respawn`), before the fight installs; a row that names its own is passed through by identity. Neither: refused by name.
On the island the retry point read from the post equals the old row's, number for number.

Proof receipts: shard-driftwood `src/scripts/ha-port-compare.mjs` from its linked scratch (`tmp/w2-driftwood`), engine
sha printed per run.

**HA14 `swept`.** `prepareSectionMelee` (and the ranged kit's equip-route check) read the swept melee policy from
`combat/items` `swept` (format 0.92, the row the `ha14-item-templates` repair copies `held/melee` into) before the
`held/melee` section, so a shard can drop the section. The island's shipped product with the policy moved onto the
items and the section gone swings the same three blows on the nearest crab (`native-held-melee-section.test.ts`).

**HA28 tabs.** No engine change: `declared-tabs-parity.test.ts` proves that the bag's own five tabs as `ui/ui` tab rows
(MAP 0, GEAR 10, FINDS 20, PACK 30, FEATS 40, no title or icon) draw a tab bar DOM-equal to the engine's fixed tabs
(only the MAP button's `data-order` says it was placed), and that a row out of order moves its button. Driftwood's
switch `tabs` writes exactly those rows.
