# 2026-11-30 Scripts and proofs read the cooked store

Meta RETIRE-PACKS-BUCKET RP9 (J555: the lane decides each script). Every script and proof that read the packs bucket's
build-keyed indexes or its address now reads the cooked store, or goes:

- Moved to `cooked.wildshard.io`: `cooked-map-audit.mjs` (MN6's nightly map audit now builds each channel's zone table from
  its signed release and placement file and checks each zone's cooked index maps and serves both map sizes; run against
  staging and production: 25 of 25 zones mapped on each), `admin.mjs status`, `pin-packs.mjs` (a pin waits for the head's
  cooked index at the channel release's cook), `page-release/production-packs.mjs` (a build signed with no cook has no
  readable head), `release-prod-play.ts` (a proposed cell's index at this checkout's recorded cook), `rooms-revision-check.ts`
  (a page follows the rooms' bytes through its zone table's index), `packs-contract.mjs` (the live read takes the grid part
  from the cooked store; a 206 there keeps `content-encoding: br`, recorded, not asserted, since no reader ranges a part),
  `fm12-staging-proof.mjs` (its 503 injection targets cooked reads), and `zone-entry-tour.mjs`'s origin check.
- Deleted: `test/pack-index-cache-r2.test.ts` (an opt-in contract on the packs CDN; the cooked CDN's rules never store a
  404, `cooked-cdn.mjs`) and `src/test/packs-origin.test.mjs` (its workers.dev guard is inside RP1's guard), and RL10's
  exemption for two stale staging heads of build 37db5402 in `production-packs.mjs`.
- Comments and fixtures that only named the address now name the cooked or releases host.

Left for RP10, the content-set reader: `contentBase.ts`, `sw.js`, `serverFolder.ts`, `page-release/content.mjs`, `packs.mjs`,
`preview.mjs`, `flow.mjs`, `content-reach.mjs`, `previousDeploy.mjs`, `clearDownloads.ts`, their tests and
`docs/server-release.md`; RP11 has `content-prune`.
