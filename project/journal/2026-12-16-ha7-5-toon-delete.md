# HA7 (lane ha7-5): the engine forgets look/toon (built, not applied)

With format's delete (plan/ha7-5-delete cbba79ca, in the trial patch)
`look/toon` is no section, so the toon look comes only from its
`look/look` rows: `toonLookInput` drops the section fallback, the
look's own lighting is always none (the style's preset), `world.updates`
reads no section, the day leftovers read only the keyed sky, and the
host ruler has no toon section root. `test/ha7-toon.test.ts` now checks
every pin with the rows. Pin-bound tests that read Driftwood's pinned
`look/toon` (toon lighting, world-days parity, toon day row) stay red
until the pin carries the `looks` upload, by design.
