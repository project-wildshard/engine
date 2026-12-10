# HA10: declared pools and streams over a population field's water (lane w2-nalati)

HOST-AUDIT Wave 2, the engine half of one zone's HA10 port, on `plan/w2-nalati` (pushed, not landed; the wave's land
window takes it). A native assembly whose riding population carries a baked water field (`pond`, `water`) gave the
host that field's `surfaceAt`, and the declared `world/water` bodies never reached the server: a shard that moves its
river onto a declared stream still swam in the old field.

Now `sectionWorld` (nativeAssembly.ts) hands the host the declared pools and streams, first body over a point in
declared order, the declared sea's rest last, when the shard declares any and the plan names no `water.*` host. A shard
with no population field keeps the sea's own path (its swell bob), so nothing else moves.

Proof, in the zone repo (its journal has the numbers): the old build (no body, the field) against the new (one stream
body, this engine), the proof tape plus three 1200-tick walks across the ford: the player's place, footing depth and
swim state equal every tick (165 wading ticks, 0.892 m deepest), every body equal. Over a 2 m grid of the cell the
wet samples are 1098 against 1095: the three apart lie on the cell's east edge line, past the stream's banks (a
stream's banks must fit the cell).

No unit test here: the only population field is one zone's riding bake; the zone's compare run is the test.
