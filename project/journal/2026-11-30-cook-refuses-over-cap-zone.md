# 2026-11-30 The cook refuses a zone over 100 MB

Meta ZONE-SIZE-LIMITS ZL7 (Cook 1.36.0; J544: every zone fits 100 MB on every tier; J547 (4): refuse, never warn). After ZL20 to ZL25 every
zone's four manifests are under 100,000,000 B on local cooks (Pine desktop whole 98,771,942 B, the largest). The cook now
refuses to write a zone any of whose sets is over the cap on the wire (`overCapLine`, the large budget tier's bandwidth from
`@wildshard/format/budget-tiers`), naming the zone, the tier and set, its bytes and its five largest files.

`budgets/baselines.json` drops its two holds, `download/phone/pine-hollow` and `download/phone/nalati-grasslands`, both still
naming SF27: the phone-download gate reads Pine 96.78 MB and Nalati 72.26 MB with no hold, and `budgets/cli.mjs check
--hard-only` passes on those measures. A test keeps the committed files free of a phone-download hold and shows an over-cap
baseline refused.

Guards: `test/cook-zone-cap.test.ts`, `test/budget-files.test.ts`.
