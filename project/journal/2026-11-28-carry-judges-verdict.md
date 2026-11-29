# A same-output carry judges the verdict's validator

> Written by: Claude (opus-ship2)

v0.1.103's staging candidate refused every zone: K1 to K6 never reached play. Main's cook hash moved to 0525a4ee
because SF23 moved the shardfile validator (4f8ad4ee to 4076dcca), and land declared it the same output as 9042bac8.
The versioned carry then copied 9042bac8's indexes with their verdicts, and each verdict names the validator that
made it. The page admits a zone only when that revision is its own, so it refused all 27.

The build-keyed carry already kept the validator in its key (SP7); the versioned carry did not. `verdictAdmits` now
gates both the held index and the donor, so a stale verdict recooks. `cook-prefill.mjs` counts an index with another
validator's verdict as missing. Meta QA 11-26 row 93.

The index at a cook key is immutable, so a recook with the same output kept the stale verdict. `writeVersionedCook` now
replaces an index whose bytes match but whose verdict names another validator. With both fixes, the 27 indexes at
0525a4ee were recooked under 4076dcca in 216 s (encodes cached).

The carry change moves the cook hash (cookWorker.ts is a cook input), recorded as the same output as e8f6d6f2.
`ship-zone-entry.mjs --browser webkit` runs the ship proof in headless WebKit too, for PV22 and QA 11-28 row 3.
