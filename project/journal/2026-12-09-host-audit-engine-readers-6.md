# HOST-AUDIT engine readers, sixth session (2026-12-09, lane ha-engine)

Engine v0.1.131 was live on shard-format 0.95.0, with 0.96.0 on npm and
the API still on 0.95 while ha-sdk moved it. So the session started with
the rows that need no new format: the pages' renderer half and the
collider filter, then the creature and mount leftovers.

## HA12/HA13: the collider filter and the page's view

- HD39 says one collider set. A step on a backdrop page, or on a page
  with `collide: false`, now adds nothing on either side:
  - the page's scene build registers the step's pieces with no
    colliders (a published `colliders` binding is empty too);
  - the server's bake install takes `uncollided` and skips a solid whose
    `ownerId` is `piece:<id>` for one of those pieces. The ids come
    from `ScenePageIndex.uncollidedPieces(steps)`: each registry row,
    alone or `<row>.<repeat>`, as both sides already name a piece
    (side-parity matches `piece:pier` to `pier`). A `declared:` owner is
    never skipped: a script may look it up.
- A page's shadow rules set a registry row's meshes' flags by its tags
  when the scene builds. The `proxy` (a library shadow model) is left
  for HA11's drawing.
- `scenePagesView.ts` runs once per frame on a page that declares pages:
  - standing in a layer hides the scene roots of the pages on the layers
    it hides, and the sun's disc when the layer hides the sky;
  - an interior lays its fill light over what the day clock wrote this
    frame (colour and intensity), puts the key light out when `sun` is
    off, and gives both back on the way out. It's the same keep-the-
    writer's-base trick the roaming fight's dimming uses, so a clock
    that writes every frame and one that writes once both come back;
  - cover answers `weather.indoors`: an `indoor` page, a cave, or an
    interior that mutes all weather or `rain`. The forest weather's rain,
    beds and painted sky already read that ask.
  It costs one scan of the near pages (boxes, smallest first) a frame
  and writes nothing while the eye stays on one open page.
- Left: a backdrop's `model` and distance band (drawing a library model
  is HA11's), exits as portals or fades, an interior's `look` and
  `lampMap`, scatter (G28) and lamp maps (G30), which are designed, not
  shipped.

## HA15: rouse, shelter, burrow and breach

- `rouse` lives in the attack budget, since it answers the same claim.
  Per camp, a body that claims while `rouse` of its camp-mates are
  roused is refused and held where it stands. A roused body stays
  roused for 4 s after its last claim, or until it falls. An authored
  spawn row has no camp, so it's never held. That's the pack's notion
  of roused the last journal said was missing: a claim is the brain
  saying it wants to strike.
- `campShelter.ts`: in the camp's weather bands, each body walks to the
  nearest `world/tags` point carrying one of the shelter's tags within
  `reach`, and waits there. Once the weather has stayed clear for `back`
  seconds, the brains and leashes take over again. The weather is read
  as a spawn's `when` reads it (`hostWeatherChannel`).
- `campBurrow.ts`: a camp with `burrow` travels under while it moves and
  no player is within its strike's reach plus 3 m. Under, hits do
  nothing. It surfaces to strike or when it stops; with `breach` too,
  surfacing next to a player stamps `breach` with the clock time. Both
  are on the body's memory (`under`, `breach`), which its save holds.
  Nothing draws them yet: the page needs a look or channel binding to
  sink the body, which is a renderer step of its own.

## HA17: riders and saddles; the deck waits on a driver

- `riders`: a player who mounts a ridden mount whose row takes more
  riders than sit on it boards as a passenger, in a numbered place
  behind the driver (0.7 m apart at scale 1). The passenger has no
  reins: its ride sits it each step behind the driver's seat, and the
  server leads it as it leads the driver. It gets off on dismount, or
  when the mount falls or nobody drives it. Passengers are in the
  ride's save (an optional field, so older saves restore).
  `DeclaredRiding.carried(player)` answers who sits where.
- `saddles`: the fastest fitting saddle in the rider's bag adds its
  `speed` share to every gait (0.5 is half again). It's read when the
  rider sits down and on a restore. There's no equip slot yet (HA14's
  slots), so the bag is the owner, as the taming item is.
- `deck` is left. A deck is a native movers row that a huge mount
  carries. Native movers are posed by their own driver each tick, and
  no driver kind follows a creature body. It needs a format answer
  first: a `follow` driver, or the deck stating that the engine poses
  the mover from the body. Asked through the coordinator.

## Pin shard-format 0.96.0

- Typecheck is clean on 0.96.0 as is: HA18's encounter fields and
  HA19's table are optional, and the guard runs on raw rows.
- Its repairs (`ha18-arena-reset` among them) change no golden
  product: a same-output cook record at 1.39.0.
- Committed in the worktree while the API was still on 0.95, and
  landed only once the coordinator said the API serves 0.96.0, since
  the format-api-gate refuses a pin above the API.

## HA20/HA18: the senses events and the four world reads

- A decision row subscribed to `senses.noticed`, `senses.seen` or
  `senses.lost` (ids 21 to 23) now hears `[actor, player]` whenever the
  world senses emit them for a body the row observes. The player is
  the one player handle, as a hit's striker is.
- `worldLight` (an observed actor's light: an interior's own, else the
  day's phase, the same table the senses read), `waterLevel` (the
  water's surface at the focused player, else at the cell's centre,
  else 0), `weatherShare` (1 while the sky's state is that declared
  weather, else 0; the sky has no blend to share yet) and `night` (the
  day clock's night phases, dusk included, as spawns read it). They
  come through a `world` port on the decision runtime, so a host with
  no clock, sky or water reads full light, day, nothing.
- The runner checks their arguments as it checks the others': an
  observed actor, a declared weather id, zeros.

## The proof resident installs its sim reads (coordinator ask)

- `createNativeProofResident` (and every caller of `prepareNativeProof`)
  ran the product's plan straight away. The tick worker's resident
  installs the product's `sim/reads` first (H18's `first`), since the
  server runs no view module. So a shard proof with an open arena or
  slots threw "needs a sim read covering arena.frame". The proof's
  install now does the same, before the cable modes and the plan.
- `test/native-proof-sim-reads.test.ts` stands Nalati's proof resident
  and finds its first read covered. It fails without the fix.
