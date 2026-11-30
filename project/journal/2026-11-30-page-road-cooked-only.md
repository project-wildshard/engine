# 2026-11-30 The content-set reader goes; the page road goes only to the cooked store

Meta RETIRE-PACKS-BUCKET RP10 (J555). `page-release/packs.mjs` publishes and verifies only a build's road (its grid-only
server book and grid parts) in `wildshard-cooked`; the zone parts it also wrote to the retired packs bucket are gone,
since rooms read zones from their cooked indexes (RP5) and the signer checks there (RP7). `flow.mjs`'s `PACKS_ORIGIN` is
the cooked host. `preview.mjs` refuses a page stamped with a content set and reads no packs bucket.

PAGE-SIZE PZ3's content base goes with it. No build had stamped one since PV17, so this is dead code leaving, not a
behaviour change for a live page:

- `contentBase.ts` no longer reads the bank's `contentBase`: `contentURL`, `pageURL` and `isContentOrigin` know the page
  and the cooked objects only. `entryTransport.ts`, `titleList.ts`, `spawnDownload.ts` and `pages/slug-meta.ts` had their
  own copies of the rule; those go too.
- `sw.js` loses the content-base cache (`__CONTENT__`, `contentRead`, the OF21 page copy, the NB11 content keys).
  `ws-content-v1` stays for the page origin's content-named parts.
- The build refuses a stamped page (`serviceWorker.ts refuseContentBase`) and `WS_CONTENT_BASE`;
  `app-build/contentBase.mjs` (the stamp) is deleted. `previousDeploy.mjs` writes no `content: true` mark, and still
  drops a kept build that carries one (RP2).
- `page-release/content.mjs` and `content-reach.mjs` are deleted, with production's content gate in `flow.mjs` (it was
  never wired) and the staging verdict's `contentBase`.

RP1's allowlist is empty: nothing tracked in engine names the bucket, its host or its keys.
