# v0.1.119 held at go-live: the box's carry proof

- v0.1.119 held at production go-live (FR-A17): the box's cook worker failed
  open-plot-desert-ruin 1f5b42894c06 and open-plot-thin-ice dcf56eddafd4
  with "Cook output changed for driftwood-isle; bump cookVersion".
- No engine commit changed the cook output. Cooking driftwood-isle 50bb372fe081
  the way the worker does (versioned output) gives 3ffcdfc7afc1 at v0.1.118, at
  3d2379a4b (the donor's own build) and at v0.1.119, warm and cold. That is the
  digest the 3594812 donor holds. The MacBook's prefill ran the same proof at
  c34ecd3e and matched on driftwood-isle and sunscar-dunes.
- The box's canary cooked other bytes for driftwood-isle. On the box, no reuse
  proof has matched since at least 11-20: on 11-28 and 11-29 the same two heads
  failed the same way against brasscap-mesa. Brotli (1.2.0 on the MacBook,
  1.2.1 on the box) compresses two driftwood parts to the same bytes. The
  box-only cause is still open, and the box's scratch can't be read without root.
- These two are production-only heads: the open-plots re-seed moved staging
  and preview on. The prefill cooks pins only, so nothing carried them. At
  earlier cook-hash moves the box cooked them fresh because no donor held them.
  This time the box itself had cooked a donor (3594812, on 12-01), so it ran the
  proof, and the thrown proof stayed in `reuseProofs` and failed every retry.
- Fix: a refused proof raises an alarm with both digests and the head cooks
  fresh. The prefill now carries every production head that no pin names, so
  `cook-prefill.mjs --check` refuses before the tag. It now names exactly these two.
