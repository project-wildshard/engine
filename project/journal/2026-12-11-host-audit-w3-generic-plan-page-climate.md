# HA9: a client-plan page draws its plain climate

Lane w3-generic (HOST-AUDIT Wave 3), 2026-12-11.

Small-looks held Dunes' weather port: in a browser beat (seven quest
flags raised one by one on a dev page) the old eased field went 0 to 1
and the port's dusk never moved. Two suspects were named: the dev raise
lands in the session player's own book while the climate reads the
world's flags, or the climate never installs on the dev world.

Neither. A scratch test on the dev page's own server
(`runStandaloneServer`, flags raised through `StandaloneGrid.raise`)
showed the session player is the lead (`actor.player`, a `LeadFlags`
book, so the raise lands in the world's flags) and the climate runs:
dusk eased tick-equal with the old field for 6000 ticks. The gap is
the page. `ShardfileClient.playSteps` returns at once for a
client-plan page (`nativeFeatures`), and the data page's climate
install sat below that return, so a plan page never installed
`installClimateView`: no climate rows read, and no channel `field`
written to `sceneScalar`, which is what `light.emitters` and the
painted look follow. w2-generic's proof read the server channel only,
which hid it.

Fix: the install is `installPageClimate`, called by the data page as
before and now by a plan page in `play()` too. Codex's first round
caught the bigger half: a grid entry of a plan shard (all live play)
builds no `ShardfileClient` at all (`regionalRuntime`), and a grid data
stay's climate passed no `field` port. So the regional runtime now
mounts `enterDataCellClimate` on the entered cell, in the cell's frame,
as `enterDataCellHud` mounts the declared HUD there, and both grid
mounts write the channel's field to `sceneScalar(<cell slug>, field)`.
A plan whose `weather.forest` feature draws the server's native
weather mounts none (`planPageClimateRow`), as its server's
`installNativeClimate` runs none when a native weather is published.
Known gap: a server weather host the page cannot see (a plan with no
`weather.forest` whose server runs `weather.program`) would mount a
view that reads no registers; no product has both. No pinned product has a plain climate row (all
27 scanned), so no live page changes.

Proof (scratch, not committed): Dunes built with its `weather` switch
on, on the dev server; the beat raised every 360 ticks through
`StandaloneGrid.raise`; each server tick the climate channel equals
`EasedFields` over the switch-off build's `weather.fields` rows (6000
ticks, 3002 changes, end 1, no tick apart), and each client frame a
climate view over the shell's net client writes the field equal to the
old value rounded once to f32 (the wire's width; 2999 frames, max
difference 3e-8). Glowfen (sdk `plan/w3-sdk` build,
switch on vs off): 3000 ticks, 326 changes, no tick apart, page within
f32. Test `test/plan-page-climate.test.ts` covers the row helper, the
plan page's field write and reset, the forest gate and the grid stay's
field write. The frame itself (emitters lighting) is
still a browser look for the zone lane.
