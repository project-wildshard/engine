# 2026-11-30 A cook bump costs one index on the live bucket (CK11)

Meta CACHE-FRIENDLY-COOK-BUCKET CK11 (J545). v0.1.105 is the first release on the zone store (cook 1.33.0). The bump
bench now runs against the live bucket: `--origin https://cooked.wildshard.io/ --index <key>`. Its local bucket holds
the live index and the bump (the same objects at the next patch version, never written to the bucket) and passes
every other GET to the origin, recording each read's `cf-cache-status`. A failed boot now names the page's own failed
requests.

Pine Hollow at its live index, pages built from the v0.1.105 tree, headless WebKit 402x874, sound off:

| Boot   | Reads | Bytes (decoded) | Edge              |
|--------|-------|-----------------|-------------------|
| Cold   | 133   | 592.5 MB        | 69 MISS, 62 HIT   |
| Warm   | 27    | 9.5 MB          | 25 HIT            |
| Bumped | 1     | 329,425 (index) | nothing passed on |

The bumped boot read nothing from the zone store. `cooked-cdn.mjs --check` answers HIT for the live index, a part and
a common file. Pages built from main after v0.1.105 boot to "Discovery of pine-hollow answered 404" on that index,
reading Pine's files from the page instead: main's page and the live index are a release apart, so the bench builds
from the release tree.
