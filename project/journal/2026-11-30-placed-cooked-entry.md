# 2026-11-30 A page enters a placed slug from the cooked folder alone

Meta RETIRE-PACKS-BUCKET RP4 (J555), the owed proof. engine@f7602b244 made a page learn a placed slug only from its
index in `wildshard-cooked`; `src/scripts/placed-cooked-entry.mjs` shows it on a headless WebKit phone (402x874, sound
off), in the shape of `cook-bump-redownload.mjs`:

- `ring-cook.mjs --versioned --ring2` cooks the build's zone (Driftwood Isle) and the placed one (Mossgate) into a folder
  laid out like `wildshard-cooked`.
- A zoneless preview build bakes a one-zone table and a one-cell catalogue naming only Driftwood Isle; its title rows
  keep only that zone's, so the page has no card, spawn row or cell for Mossgate.
- A local bucket serves that folder, a placement file signed with the API's placement key (the only key a page believes)
  and Mossgate's catalogue entry (`VITE_API_ORIGIN` points the build there).
- The tab carries `__WS_PLACEMENTS__` and a Zone Select tap for Mossgate, opens `/` and must reach gameplay in it.

It fails unless the page cards the slug from the placement file, reads its cooked index and zone store from the bucket,
wears its hero (three images the bucket serves, HG4) and asks no packs host. Run on 11-30: Mossgate entered at (1,0),
33 zone-store reads (13.8 MB), hero images of 33, 115 and 147 KB, no packs host.

Pine Hollow cannot be the placed slug: it has a custom runtime, and a placed slug is admitted as a shard file folder,
which refuses one (`clientSource.ts`, "Custom runtime requires native runtime composition"). The API places author
uploads, which carry none, so the proof places Mossgate, a real staging upload.
