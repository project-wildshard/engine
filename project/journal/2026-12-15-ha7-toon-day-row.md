# HA7: a toon look with no day, read from its row

Lane ha7. Driftwood's `look.toon-day` port (switch `looks` on its
plan/ha7) takes `sky.day` and `sky.cycleSeconds` out of `look/toon` and
ships the one `world/days` row the format's `ha6-day-sky` and
`ha6-sky-leftovers` repairs write from them. The engine already reads
that shape (`toonSkyDay` over the row, ecab716be and ebafcbba1, both in
v0.1.144), so no reader changed. The existing parity tests only ever
handed `toonSkyDay` a look that still names its day.

`test/toon-day-row-only.test.ts` holds the switched shape on every pin
with a toon look: the bare look refuses alone, and with the repaired
row it draws the sky it drew (frames as point and preset, so the row's
place-named keys drop out) and runs the server's clock step for step
(1200 steps, the curves `toonSkyDay` lends `sectionWorld`). About 3 s.
