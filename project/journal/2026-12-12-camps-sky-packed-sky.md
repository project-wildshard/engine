# A day row's packed photos need no unpacked image (lane camps-sky, plan/f112)

> Written by: Claude (agent), lane camps-sky (HOST-AUDIT HA6).

A shard's `sky` switch (keyed look to a `world/days` row) was refused twice over. Its generator writes the row with
the format's own HA6 steps, which name each photo's unpacked image and gain map from the look's `keyFiles`. The shard
ships neither (they are its bake's sources; the page draws the packed keys, `look/sky/*.bin`, because its page-mode trim
is on in both modes), so the format's art check refused the build, and `photoKeyFiles` threw on any photo without them.

The fix is the row naming only what ships. A packed photo (texels, horizon, `file` the packed key) may leave `image`
and `gain` out; the format schema already admitted it (format `plan/camps-sky` on `plan/f112` says so and tests it).
Here `photoKeyFiles` returns only the photos that name the pair (one half without the other is refused by name),
`photoSkyInput` no longer asks for them, and `keyedSkyRender` draws packed keys on every page when any photo names
no unpacked image (`photosUnpacked`). A row that names them draws as before, so repaired copies are unchanged.

Not taken: changing the format steps to stop naming the pair. Stored copies hold the steps' output, the F112 cut must
not move the chain id, and a step sees only JSON mounts, so it can't tell whether the images ship.

## The server lost the light curves too

With the art check passed, the switch build played tick-equal on the walk, the fights, the rain and the old save, but
the rivals case (the elite fought at phase 0.95, night) went apart at row 6: two bodies fewer, 18 events to 22. The
server clock was the same (phase, rate, schedule), but its spec had no `curves`: `sectionWorld` (nativeAssembly.ts)
takes the night, dusk, dawn and lamps curves from the keyed look the row was repaired from, and the switch drops that
look. The row carries them in `sky.curves`, and the page already reads them there (`photoSkyInput`). So a photo dome's
row with no keyed look left now lends the server clock `keyedSkyDaySpec(photoSkyInput(row)).curves`; a test holds them
equal to the look's at 401 phases on the keyed pin. Rerun: rivals identical over 1000 rows, 22 events.

Proofs in the meta F112.md note: the shard's switch build against its main build, tick for tick, and the sky at
dawn, noon and dusk against main's build.
