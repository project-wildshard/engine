# 2026-11-30 Server releases check the cooked store

Meta RETIRE-PACKS-BUCKET RP7 (J555). Before it signs a channel file, `publish.mjs` held the build until its server book and
parts were in the packs bucket, read with that bucket's credentials (and it asserted the bucket's name, C26). Rooms now read
only the cooked store (RP5), so the gate reads where they do: the build's grid-only book and its grid parts on
`cooked.wildshard.io`, and each pinned zone's cooked index and server pack at the release's cook. A release that names no cook
holds. The reads are public, so `server-release.yml` passes no packs bucket variables and the signer needs only the release
bucket's pair.

Proof: `test/server-release-ci.test.ts` (the J234 held and published path on both channels now runs against a cooked store
fixture; the PV25 test covers each missing piece and the no-cook hold), and its `publish.mjs --check` run admits both
channels with no `R2_PACKS_*` or `R2_BUCKET_PACKS` in the environment.
