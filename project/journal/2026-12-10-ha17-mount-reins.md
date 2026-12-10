# HA17: a declared mount's stride, roads and charge throw

Lane w2-nalati, third session. The old ride law feeds the reins a stride phase per body (the spur is scored against it),
its road lines and a stampede throw; the declared mount fed 0, nothing and null. Format plan/w2-format-nalati 74cd383
names them on the species `mount` row (`stride`, `roads`, `thrown`); this reads them.

- Stride: every body of a species whose row has a `stride` keeps an `AnimalPoseLaw` from the start (never near, so no
  bones; the old roster's bound of 64), stepped at the body's own dt after bodies. Its phase goes into the reins frame,
  and a seat starts from it. The declared step's save gains `strides` (optional; an older save restores as before).
- Roads: a `world/tags` tag. Its links, in declared order, are the lines (a link from the last one's end extends it).
  `installDeclaredRiding` takes the cell's tags section; the declared shard path passes it.
- Thrown: `groupCharging(host, body)` (groupRuntime) says whether a herd drives a body in a charge (stampede, or its
  stallion charging). A mount whose row names `thrown` is jostled by one, and at a gallop the rider comes off and takes
  the hit (`env.ride`, the row's label).

Proof (`test/mount-reins.test.ts`): the old law (`installMountedPlayer`, the shard's own riding program) and the
declared mount ride the same 600-tick reins tape (walk, spur taps, a held gallop, a turn onto a road) on one engine:
mount and rider place and the mode equal every tick at 1e-9. Without the stride the same tape drifts apart. A save
mid-ride restores tick for tick.

Found: the old law's stampede only takes a body as a capsule's owner, but a body's own capsule names it by id
(`SimHost.creatureMotorOptions`), so on the server no stampede has ever jostled or thrown a rider. The declared one
resolves the id and does. A shard that turns `thrown` on changes play, so Nalati's port leaves it off to keep the
old host's ticks, and the call goes to Jake.

Then the ride rules the old law asked the zone's riding program (`rules.project`): the dismount site and the panic.
Format 98978b9 makes them data on the mount row (`dismount: { side, thrown }`, `spook: { signals, near, far, long,
short, bite }`); a distance rule over numbers needs no WASM hook. The declared mount stands a rider down to the body's
right (the left past the cell's edge, over a deck when it stood on one) and bolts on the signals its row names. Proof:
the same test file rides both laws 460 ticks through five creature signals (a near scare, a far bolt, a bite on the
rider, one out of range, one the row does not name), dismounts and walks 30 more: equal every tick, the rider's site
included. The mount's accept rule stays the primitive's own (bonds are next).

Format review round 2 found a road link with an end riding a piece measured in two frames at once; format now lays a
road on world points only, and `taggedRoads` skips such a link the same way.
