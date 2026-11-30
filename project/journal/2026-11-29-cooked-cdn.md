# 2026-11-29 cooked.wildshard.io caches at the edge (CK8)

Meta CACHE-FRIENDLY-COOK-BUCKET CK8. Parts and indexes on cooked.wildshard.io answered `cf-cache-status: DYNAMIC`
on every GET: PACKS-CDN's cache and Brotli rules were written for packs.wildshard.io, and when the cook moved to its
own bucket (PV25) only the header rules came along. A phone that missed its own cache went to R2 every time.

`cooked-cdn.mjs` holds the three rules as data: `cooked_cdn_default` (cache every object but clear-cache.json, TTLs
from its own Cache-Control, a 404 never stored, so a prefill's early index read can't stick), `cooked_cdn_parts`
(`.pack.br` one year at the edge) and `cooked_cdn_brotli` (Brotli, gzip, none: a stored `br` part stays `br`). Before
applying, a survey of the bucket's 3194 keys found every sampled object carrying its own Cache-Control, and the
`max-age=300` ones are written once under `cooks/<ver>/`, so the default rule caches nothing that changes in place.

This Mac holds no zone-edit Cloudflare token, so the rules went live through the Cloudflare connector, posting the
script's own `--print` JSON by `ref` (three added). With a token, `--run` does the same and a dry run prints what
would change. `--check` reads production's zone from releases.wildshard.io and GETs its index, a part and a
`common/` file until HIT: all three HIT with `br`, and clear-cache.json stays `no-store`. It runs daily in
content-prune.yml and fails on DYNAMIC.
