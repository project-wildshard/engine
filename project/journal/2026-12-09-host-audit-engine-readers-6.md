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

## HA19: the quest table reader; the guard is gone

- The flag-only quest graph stays as it was. A condition's `world` part
  is lowered to a derived flag (`#world:<n>`, one per distinct part),
  added to the condition's `all`. Each player's book raises it while the
  part holds for that player, read four times a second. So a night-only
  `done` waits for night, and the graph moves the moment the world does,
  with no second matcher. The derived flags are claimed as personal, so
  each player keeps their own.
- The world reads live in `server/game/quest/questWorld.ts`, as a
  spawn's `when` reads them: the day's world phase, the sky's channels,
  depth at the player, cover and layer from `world/pages`, height, plus
  the water's level at the player (`tide`), riding (driver, passenger
  or vehicle seat), the XP owner's level, and a fight on the player (an
  engaged encounter whose arena holds them). A host without the port
  refuses a table that reads the world, so nothing passes by flags
  alone.
- A step's `goal` counts events since the step began, in `where`'s
  tagged places when it names them. `kill` comes from the host's credit
  rule (the body's id or species), `reach` from the player entering a
  place carrying the tag, `collect` from the bag's count rising, and
  `talk` from a conversation ending. `interact` and `event` come in
  through `DeclaredQuests.goal(player, kind, match)`: format has no quest
  event registry yet, so the WASM row or interaction owner calls it.
- A step's `fail`: `when` holding or `after` seconds raise `sets`.
  `retry` starts the step's goal and clock over; otherwise the quest is
  given up (`#gaveup:<quest>` sits in its `startWhen.none`).
- A `sense` trigger raises its flag on the player a foe noticed, saw
  or lost, filtered by species and `when`.
- Happenings run on one world schedule: `every` plus a seeded `jitter`.
  One starts when `when` holds, a player is `near`, its `queue` is free
  and its `scope` allows (no fight on anyone, the layers). `active` is
  up while it runs. `won`, `lost` or `lasts` running out ends it, and
  its outcome sets and clears world flags. The schedule and the steps'
  counts ride a joined `quest.table` step, so older saves restore.
- Collections pay each reward once its count of finds is up (its flags
  and coins). Boards have a seeded pick per period (`boardOffers`).
  Nothing serves a period key or draws a board yet: the platform's
  daily and weekly key isn't in the engine. Chapters are the page's
  chapter view, so they're still read only by the format.
- Left: the beacon (the page draws it), board and chapter HUDs, and an
  `event` goal's registry (format).

## The Dunes Matriarch regression (0.1.130): HA29's settle moved the spawn

- The coordinator asked why Sunscar Dunes' Matriarch fight went from
  7428 to 6963 ticks on 0.1.130, with skitterers pushing the player off
  the stair. A bisect ran headless against Dunes' own route.
- The cause is 287e264f2 (HA29 placement reads `world/waypoints`), not
  245cb7d05. Dunes authors no posts, but format's `ha29-spawn-posts`
  repair writes `world/waypoints` into every rebuilt product. That
  switches on the generic placement, and every respawn settles.
  `clearStand` refuses Dunes' spawn, (0, 18.15, 0), because no floor
  ray there reads the ground. So `openGroundNear` moved each respawn
  0.75 m, and the fight's deaths, boss HP and creature places drifted.
  That's a regression: the repair is data-only and the bar is "plays
  unchanged".
- The fix is in `settledStand`. A point whose standing capsule meets
  nothing solid, and that has no ground above its feet, is placed as
  given, as the old placement placed it. Only a point inside geometry
  or sunk in the ground moves to open ground. A heightfield answers no
  shape test from below, so a sunk point is read by its floor ray.
  Unstuck's first press still uses `openGroundNear` directly.
- A probe on the Dunes fixture now settles the spawn at exactly
  (0, 18.15, 0). The bisect showed that an unmoved spawn gives 7428
  ticks, so shard c4c73c2's 300-tick rest can go back to 30.

## HA18: the fight fields in the one generic fight

- `PhaseEncounter` reads an encounter row's HA18 fields. No boss host
  or zone file is involved.
  - `grace`: no damage in the fight's first seconds.
  - `arena.reset`/`leash`: `left` is the old `room`, `drawn` the old
    `open`, reset past `leash` metres.
  - `resume`: on a wipe, `full` goes back to the first phase, `phase`
    (the default) keeps the checkpoint, and `keep` holds the wounds
    for `keep` seconds, then the boss is whole.
  - `modifiers`: `pick` rows seeded per key period. `run` counts the
    fight's runs; `daily` and `weekly` read a platform port, 0 until
    one exists. They scale hp, the boss's own blows, its run speed, and
    its moves' wind-ups (never shorter).
  - `windup`: a floor on the moves' wind-ups.
  - A phase's `moves`: the latest phase that names moves picks them in
    turn, through a strike catalogue bound from the shard's strike
    rows. A decision-owned fight keeps its own.
  - `hazards`: a phase starts them; disc, ring or tag volume. Each
    strikes the players inside with its strike row's damage every
    `every` seconds, until `lasts` or the fight's end.
- The fight's clocks (since, runs, keep, hazards) ride its snapshot as
  an optional part, so older saves restore.
- Left:
  - the `mover` and `route` arena kinds (refused by name until read);
  - `persist` (the snapshot already carries the fight; keeping it
    between restarts is the platform's save);

## Fix forward: a restored fight counted a new run

- `decision-simulation` diverged after a restore. A restored fight's
  last-step state started at `dormant`, so its first step counted a new
  run and moved `since`. The state now rides the restore, as the
  boss's own state does.

## Format's asks for the 0.98 pin (the ones that fit 0.96)

- The `RETIRED_HOSTS` guard is gone. A host no installer reads falls to
  the switch's default and is refused by name, so format can delete the
  four `population.*` hosts.
- An unknown decision binding variant is refused by name at setup.
  `lifecycle` no longer falls through to `binding.zone`, so format can
  add the `happening` binding.
- A decision `signal` also counts as the named event for an `event`
  goal, for every player in the room. With 0.98's `quests.events`, the
  event ids are signal handles.
- These wait for the 0.98 pin, because their fields aren't in 0.96:
  - the `graph-glsl` probe for `sceneMask`/`worldField`;
  - dropping `heldBoss` from SERVER_INSTALLERS;
  - refusing `scripted: true` encounters until a verb starts the fight;
  - reading quest `giver` (a giver with no `startWhen` starts at once).

## HA18: the windup floor on the body's own strike

- `SimHost.floorWindup(id, least, factor)` floors a body's own strike
  at the fight's `windup`, lengthened by a modifier's. A slower strike
  keeps its own. It closes the HA18 leftover listed above.

## HA18: interior and tagged arenas

- An `interior` arena is its `world/pages` page: a point is in the
  fight's place while the page holds it. A `volume` arena with `tags`
  is those `world/tags` volumes. Otherwise it's the sphere, as before.
- A `route` arena's centre travels its `world/tags` points at its speed
  while the fight is on (looping or stopping at the last), and stands
  at the first between fights. It's derived from the fight's start
  tick, which is already saved.
- A `mover` arena is refused by name until it's read. The deck (HA17)
  needs the same thing: a body or arena riding a mover.
