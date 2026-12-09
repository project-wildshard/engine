# HOST-AUDIT Phase B, engine readers (2026-12-09, lane ha-engine)

shard-format 0.90.0 and 0.91.0 shipped the F steps of HA6 (one day
clock and sky), HA8 (tags on placed things), HA10 (one water) and HA29
(placement, saves, respawn, travel). This lane writes the E steps: one
generic reader each, the old readers kept behind the format's
migrations, so a shard that has not rebuilt plays as it did.

## The pin (0.91.0)

- Typecheck is clean on 0.91.0 as is: everything new is optional.
- host-ruler roots list `world/tags` and `world/waypoints` with no
  host until their readers land (the table must name every section
  the format declares).
- The golden cook moved: `ha29-spawn-posts` writes `world/waypoints`
  from made-up-old's `world/spawn`, so the cook's output is different,
  not just its hash. Cook 1.38.0, not a same-output record.
- land's format-api-gate refuses a pin above the API (0.89.0 at 06:30
  UTC); lane ha-sdk moves the API to 0.91.0, and this lands after.

## HA8, the tag reader

- `src/shared/game/shardfile/placeTags.ts` is the one reader of
  `world/tags`: points by id and tag (a point riding a mover or piece
  is carried by the pose port when asked, so it moves with it),
  volumes (endless column, turned box, sphere) and which hold a
  position, the way graph (arcs out of a point, cheapest route), and
  the placed rows by tag across every family the format tags (props,
  panels, targets, talks, runtime spawns, creature spawns, movers,
  world targets and spots, vehicle docks). `productPlaceTags(product)`
  builds it from a product, movers at their rest pose unless a live
  pose port is lent.
- The lint the plan asks for ("engine code never compares a tag
  name") is a test beside it: no call into the index with a string
  literal (`test/place-tags-lint.test.ts`). Strike tags (`cover.exempt`) are the engine's own contact
  words, not place tags, so the test reads only the index's questions.
- Not here: a creature spawn's `place` (stand on a point). Every
  spawn reader reads `at` (about fifteen of them), so moving them is
  HA15's (creatures and spawns), which needs this index. Scene pieces
  are listed by the format but read from `world/scenes`' blobs, which
  HA12/HA13 own.

## HA6, the day clock reads `world/days` first

- `worldDaySpec` (`src/shared/game/looks/worldDay.ts`) is the one
  reader of the row: units, start, schedule, `mode` (a `fixed` or
  `scripted` clock moves only when set), `rate` (a phase clock's cycle
  is the schedule's seconds over it; an hour clock's segments run at
  it), named `times` (picked like a fixed pick), `night` (the one
  world-phase read; each old reader's own default when the row names
  none), and `path` (the same arc formula the keyed looks used, now
  one function, `arcSunAt` / `arcMoonAt`). Every hour pick wraps into
  [0, 24), so a pick of 24 is 0, as the format's journal asked.
- The server's native assembly now reads the row before the toon and
  keyed look clocks. Those looks still hold the night, dusk, dawn and
  lamps curves the row has no field for (the format says so), so they
  lend only those curves until the shard rebuilds on the generic sky.
- The proof: `test/world-days-parity.test.ts` runs the format's own
  `ha6-day-sky` repair on every pinned product with a look clock
  (Driftwood's toon, Pine's keyed sky) and steps the old clock and the
  new one side by side over two days: hour, phase, world phase, sun,
  moon, the four curves and every fixed pick agree. So no zone's clock
  moves when its upload is migrated.
- Left: the page's sky still draws from the look sections (keyed
  sky, toon sky, painted look); drawing `world/days` `sky` (dome,
  keys, named weather/area/mood keys, exposure, sky objects, cloud
  shadow) is a renderer job of its own, and `ease` (a scripted time
  blending in) waits for it. Nalati's clock in its named weather file
  moves when Nalati rebuilds (Z).

## HA10, one swell and a driven level

- `waves.ts` no longer keeps its own Gerstner arithmetic: its terms
  are the format's `swellTerms(LAGOON_SWELL)`, and `waveDisplace` /
  `waveHeight` take any body's terms (the zero-allocation loop stays,
  since boats and foam call it every frame). A test holds them to the
  format's `swellDisplace` / `swellHeight` bit for bit, and `seaDamp`
  is `shoreDamp`.
- A declared body's swell is its own `swell`, else the lagoon's for a
  sea's deprecated `waves: true`. The format's `ha10-sea-swell` writes
  that same swell, so a migrated Driftwood rides the same sea: the
  test holds a flagged sea and a migrated one equal at every point.
- `driver` (`levelDriver.ts`): a tide reads `tideLevel` on the clock
  it is handed (server: the host's fixed-step seconds, and its day
  clock's days for `per: 'days'`); states stand at `start` and ease by
  `statesLevel` when moved, a move turned back retracing its curve.
  Both are pure functions of the clock, so the server, the page and a
  replay agree without stepping anything. `bodyDepth` is the format's
  `waterDepth` over a body.
- Server: the three places that gave the swimmer a `bob` from the
  lagoon sum now read the body's own swell (`water.sea`'s native host
  keeps the lagoon when its sea declares none, as it always did).

## The script ids move with the format (HA27's engine half)

- 0.91.0 renamed the script ABI ids (`SCRIPT_V1_*`, `ScriptV1*`,
  `scriptV1Layout`, `scriptV1Identifier`) and kept the old names one
  release as deprecated aliases. The commit lane's lint has no types,
  so it passed; the push gate's typed lint refused 115 uses. Every
  engine use, tests and fixtures included, now imports the new names
  from `@wildshard/format/scriptAbiIds`, so the aliases can go next
  format release. The scenario fingerprint reads the table where it
  now lives (`script-abi-ids.ts`).

## HA29: placement reads world/waypoints

- One reader, `WaypointPlaces` (src/shared/game/shardfile/waypoints.ts):
  start post, checkpoints as the respawn book's places, encounter
  retries, travel posts by reach/flag/open, `restore` through the
  format's `restoreSavedPlace`, and `worldStamp` (fixed colliders
  only: movers and toggled panels never move it).
- The native level's start is the start post. The ha29-spawn-posts
  repair writes it from `world/spawn`, so it is the same place, and a
  shard with no posts gets its spawn.
- A shard with `world/waypoints` respawns at its checkpoint posts first
  (its discovery places still follow until HA29's delete step), every
  respawn settles on open ground (`openGroundNear`, rings of
  `clearStand`), and Unstuck is two presses: near open ground first,
  the checkpoint on a second press within 8 s. A shard with no posts
  keeps the old placement exactly (the old Unstuck test is unchanged).
- Left: the save side (PlayerDoc v2 holding a `SavedPlace` with the
  stamp; a save shape change wants the lock, a version and a
  migration), travel's host command, a skip volume tag for the
  open-ground search, and the settle on the dedicated join seat.

## HA29: the save holds the place by id (PlayerDoc v2)

- `PLAYER_DOC_VERSION` is 2. The new optional `place` is the format's
  `SavedPlace`: posts reached, respawn post, position, world stamp.
  Migration 1 to 2 is the identity, because a v1 doc has no place and
  loads at its `at` as before. `parseDoc` climbs the steps, and
  saves.lock records migrate[1].
- Rollback: an old (v1) server meets a v2 save and answers "Server
  updating" (WR7). That is by design, but it means v0.1.130 and later
  cannot be rolled back without players seeing a retry.
- `PlayerPlaces` (server/game/playerPlaces.ts) watches reached posts on
  the respawn book's observe ticks, writes the place, and restores it
  through `restoreSavedPlace`. A save under another stamp loses its
  position and its respawn footing, and the player stands at their
  post. A `world/waypoints` with no `save` keeps positions, as every
  save did. Only `save.place: 'post'` stands players at their post on
  reload.
- Every import onto a shard with posts settles on open ground.
- A pin-backed proof (test/waypoints-parity.test.ts) runs the format's
  repair on every pinned product. The start post is the spawn, and
  each retry post is the encounter's respawn. The tag index behind
  posts is built lazily: a shard with no posts never reads its tags
  on boot.

## HA10: falls are drawn

- A declared fall (`world/water` falls) is now a sheet from lip to
  foot, as wide as its row, across the way it pours. A straight drop
  faces the body it feeds. It uses the look's water material, or the
  default surface (two-sided), on the standalone page and in a grid
  cell. Not yet: flow scrolling, splash at the foot, and the drawn level
  following a driver. That last one needs the server's clock on the
  client; the page's wave clock is its own load time.

## HA29: a fight's retry settles too

- The respawn book carries `settle`. It is null unless the room takes
  the generic placement, so shards with no posts are unchanged. A
  PhaseEncounter's and a boss row's retry teleport read it, so a
  player put back for a retry lands on open ground. Grid crossings,
  dev teleports and road rooms still place where they are told.

## HA10: one water clock on both sides

- A driven level now reads `stepWaterClock` on both sides: the fixed
  step's seconds (`tick × FIXED_STEP`, the swell law P1-E5.3-A14) and
  days of the shard's `world/days` length.
  - The server's tick is the host's.
  - The page's tick is the player's, which the predictor sets to the
    server's on every frame it adopts.
  - Before this, the server read `host.clock.now` and the page read its
    drawn wave time, which counts from page load.
  - test/water-clock-agree.test.ts holds the two levels equal tick by
    tick.
- The plain drawn surfaces (installClientWater, standalone and grid)
  stand at their driven level on the same clock.
- The world/days clock already agrees: the page follows the server's
  published day phase (wirePage `followDay`).
- Left:
  - a states driver's moves are not replicated yet (they need a row,
    like the day's);
  - a graph-drawn surface (a client plan's `world.water`, Driftwood's
    ocean) does not follow a driver.
- The first land of the clock went red: test pages with no `rows`
  broke the page clock, which read the day length on build. It now
  reads the day length lazily, the first time a driven level asks for
  days, and accepts a source with no rows.
- Graph-drawn surfaces (a client plan's `world.water` rows) now follow
  their body's driver on the same page clock, unless the surface has
  its own lowered/full transition.

## Main went red on f00122704: fixed forward

- test/durable-checkpoint-witness.test.ts (hosted-only, so the push
  gate never ran it) wrote its tampered documents at `saveVersion: 1`
  over a row the room had just written at v2. The save store refuses
  an older version over a newer one (WR7), so the tampered write never
  landed. The "cannot import" case then certified from the good v1
  row, and the parser-recovery case had no previous copy and was
  quarantined.
- The engine was right and the test was stale. It now writes at
  `PLAYER_DOC_VERSION`, and both cases check what they meant to: no
  certificate from a document that cannot import, and parser recovery
  stays unknown.

## HA28 and HA14 E steps on shard-format 0.92.0

The coordinator's new order: the E steps that unblock the format come
first, then the HA5 leftovers. I shelved the hoverboard decoupling
half-way (the patch is saved in the session scratchpad). It moves the
board law behind a seam on the motion world, and about seventeen
engine tests ride the board through it. That is a full afternoon, and
it is not one to land this close to the release.

The engine pins 0.92.0 here, but the push gate refuses a pin above what
api.wildshard.io serves (0.91.0). ha-sdk moves the API first, then this
lands.

- Core actions `ammo.next` and `mode.toggle` bind the engine's
  `bolt.cycle` and `hover`. The input service reads either name
  wherever an action enters (a context's actions, keys, blocks and
  touch verbs, a press, a bind, a query, a restored snapshot). The old
  names stay the engine's own until the D step, so a player's saved
  key overrides keep working. Data may now be renamed.
- Icon fields accept `<atlas>:<cell>`. The engine's `IconId` widens to
  include an atlas ref, and `icon()` draws a declared cell: the atlas
  image under a viewBox around that cell. A shard's `icons` widget rows
  install with its declared HUD, and their images go through the
  format's inert-SVG parser. A grid data cell's stay has no admitted
  assets at hand yet, so there only an inline-data atlas draws, and a
  hashed one's cells come out as empty glyphs.
- `ammo.kind` is read: when a row says its kind, the HUD's status
  words and the bow check follow it, not the touch mode. The reload
  chip stays on the legacy `magazine` flag until D. The migration
  fills `magazine` for a throwing row (legacyAmmoKind), and reading
  that as a reload chip would show one on Nalati's spears.

Commits: the pin; the action aliases (InputService); the atlas icons (icons, declaredIcons, declaredHud); ammo.kind (Equipment).
- A marker's `mark` sets its pin's look (`data-mark`, `ws-mark-<mark>`),
  and its `when` shows it only while that declared bool holds, read
  in the late phase with the counters. A boss panel's `phases` are
  where its bar marks the phases; without them, the encounter's own
  phase shares. The panel's `sub` line waits for the widget bindings
  (an engine read such as `boss.phase` needs the read table first).
- Widgets, first cut (`engine/ui/widgets.ts`): `meter` and `readout`
  draw in the HUD's bands (`status` band 2, `xp` band 1, `tracker` and
  `chip` band 4) in the counter row's look, with tone, icon and the
  show rules (`always`, `fight`, `change` with a 3 s linger, `below`,
  `when`). They read numeric declared fields by name. Text fields and
  the engine reads (`ENGINE_READS`) are not served yet, and a widget
  with nothing to read stays hidden. The other kinds and slots are
  listed as waiting: chip, badge, purse, slotbar, plate, banner, tab,
  panel, mapLayer, setting, theme and verbs.
- The first land stopped at check:cook-record, because the 0.92.0 pin
  moved the cook inputs. 0.92.0's 0.1.0.6 repairs (`ha14-item-templates`,
  `ha28-hud-rows`) write data into products a cook migrates, so this is
  a cook bump, 1.39.0, not a same-output record. The golden digest is
  unchanged.
- The second land stopped at lint: `IconId` now includes atlas refs, so the
  achievements row's icon name counts as authored text in its markup.
  The name now joins the class list instead.

## Walk tapes: a proof tape that asks no fact, on every shard

The coordinator's call: prove refused the old zones. A native-runtime
shard (three of ours) threw "Author proof requires data-only gameplay",
and a tape had to ask a quest or race fact, which three data shards
have none of.

- `requiredFacts` may be empty now. A data-only shard's grid proof
  takes such a tape as it is: residency, the refused save, the restore
  and the suffix replay all still run.
- `proveWalkSimulation` (host/headless.ts) is the walk tape for any
  shard. It runs the tape to its checkpoint in the real worker and
  takes the commit, then runs on to the end. A fresh worker restores
  that commit and replays the suffix. The proof refuses unless both
  runs reach the same continuation byte for byte and emit the same
  effects; on a refusal it names the first path that differs. A
  native shard walks from its built folder (`product`), in the room's
  world. The folder is passed on only for a native shard, so the SDK
  can lend it for every shard. It reports the ticks, the suffix, how
  far the player got and any facts on the way.
- I walked all seven pinned zones and an open plot, 600 ticks with the
  save at 250. Two failed at first. The tick adapter's fall net kept
  each player's last firm ground in a closure, outside the save. The
  straight run caught a fall on that ground, but the replay stood the
  player at the start. The nets are now a continuation
  (`ResidentFallNets`, `host.fall-nets`), joined, so older saves still
  restore. They are made while the world installs (a new `install`
  option on the cell world), so a restore fills them. The deprecated
  bare resident (`createNativeHeadlessAdapter`) keeps its unsaved net,
  because the recorded proof witness checkpoints would move. A shard
  whose sections carry `sim/runtime-plan` should walk with its folder.
- Left for ha-sdk: `wildshard check` skips prove for a native shard.
  For a tape with no `requiredFacts` it should call
  `proveWalkSimulation(shard, assets, plan, { sections, product })`
  with the built folder, and print `moved`.

## HA14: a held row's touch verbs, and no touch mode needed

- An equipment row's `touch` is optional in the engine now, so the
  format can make it optional and later delete it. `touchModeOf`
  reads the row's legacy mode while it has one. Otherwise it reads
  the format's legacy verbs backwards: a drawn attack is a bow, a
  charged heavy is melee, a charged aim is a throw, anything else is
  ranged. A row with neither gets the unarmed melee layout. The ammo
  words and the bow look read through it.
- The touch layout takes a held row's own verbs. Attack, aim, heavy,
  lock, reload, jump and dodge stay the layout's discs. The first two
  verbs past those ride in the verb slots, in a small context above
  the item's own (`held.verbs.<row>`), pushed and popped with it. A
  `hold` or `charge` press is a held button.
- Not yet: a verb re-dressing a disc (its label or icon on attack or
  aim), and a mount row's verbs (ModeVerbs widgets).

## HA28: engine reads, boss reads and the boss sub-line

- `engine/ui/engineReads.ts` is the read table the widgets lacked. The
  owner that already knows a value serves it for its scope: the HUD
  serves the health and ammo it draws, and the page's day clock gives
  `clock.hour` and `clock.phase`. A declared HUD with boss panels
  serves `boss.name`, `boss.health`, `boss.phase` and `boss.shield`
  from the panel being fought. A read nobody serves is undefined, and
  a widget reading it stays hidden, as before.
- A boss panel's `sub` binding draws under its bar, read as a number
  readout reads it, a read's words as they are. An empty value hides
  the line.
- Still unserved: stamina, breath, progress, `clock.day`, weather,
  water, place, quest, target, activity. Each waits for the owner who
  knows it to serve it. Text state fields are not on the wire for a
  widget yet.
- Two more kinds draw: `chip` (title, figure, sub-line; the tracker's
  band, while its bool holds) and `badge` (the level, and the XP bar
  against the next mark). A badge reads its bindings, else
  `progress.*`, which nothing serves yet. HA30's progression row is
  that owner. Still waiting: purse, slotbar, plate, banner, tab,
  panel, mapLayer, setting, theme and mode verbs.

## HA14: a strike's timed effects

- An item attack's `effects` go on what a blow lands on. Each uses
  its own `seconds`, else the effect's. A `chance` under one is rolled
  on the room's seeded gameplay stream. Only the authority puts them
  on (`hitEffects` on the item ports). A page has no such port, so it
  shows them as the owned status lines say, and never rolls its own.
- The shard's `timed` economy effects join the room's status owner
  (`declaredTimedEffects`, `StatusEffects.declare`). They last their
  `seconds`. A `tick` that takes health is the owner's periodic
  damage. A tick on any other attribute is not run yet. An id the
  starter rows already define keeps the starter's.
- `refresh` is read: `renew` (the old behaviour), `extend` (adds the
  new span) and `add` (a stack up to the max, then a renew).
- Not yet: effects on `combat/strikes` rows and creature strikes,
  whose hits go through their own owners, and `pull`, `reflects`,
  `reflectable` and kill `credit`.

## HA14: kill credit

- `items.credit` is read on the server (`killCredit.ts`). The room
  notes the last player blow on each body and the tick it landed.
  When a death has no player's killing blow, it is the causer's if it
  comes within `seconds`. A world death (`env`) counts only with
  `environment`. Outside that window, or for a world death without
  `environment`, it is nobody's hand, so everyone present gets it.
- A player's own killing blow is untouched. A shard with no `credit`
  keeps the old rule, where a meaningful share counts for as long as
  the body lives.
- The hit clocks are a joined host adapter (`host.kill-credit`), so a
  resumed room credits a death the same way, and an older save
  without it still restores.

## HA28: banner and purse

- A `banner` says its `ui/strings` words when the engine tells its
  moment. They go through the HUD's toast queue, which is the one
  lane for moments (`serveBanner` / `engineBanner`). The engine tells
  two moments today: `quest-complete` (a quest's step goes to none)
  and `boss` (a fight starts). `level-up`, `discovered`, `area` and
  `happening` have no owner yet. A key the shard's strings don't
  hold stays quiet.
- A `purse` row shows the shard's one currency (its loot economy's
  `currency`), with its name and the entered purse's balance. It
  shows for a moment after the balance moves. Any other id stays
  hidden, since a shard has one currency today.

## HA28: theme

- A `theme` row's palette becomes the engine's colour tokens on the
  page root for the scope's life. The accent maps to `--ws-cyan` and
  its washes, ink to the text tokens, paper to the glass, and bad,
  warn, good and calm to the tone colours. Its frame is set as
  `data-ws-frame` (no frame styles yet). On dispose, the engine's own
  values come back.
- Fonts are not applied yet: a font asset still needs a loader.

## HA28: atlas images in grid data cells

- A grid data cell's HUD now gets its copy's admitted assets when an
  atlas image is a hash (`hashedAtlas`). The entered native cell's
  HUD gets its admitted assets too. A hashed atlas cell then draws on
  the grid as it does on a one-shard page. A copy with only inline
  atlases keeps no assets for its HUD.

## HA28: target reads and mode verbs

- The combat layer serves `target.name`, `target.health` and
  `target.health.max`. The target is the locked enemy, else the one
  the aim rests on. `target.rank` still has no owner.
- A `verbs` row puts a movement mode's touch verbs in the verb slots
  while the player is in that mode (`modeVerbsContext`, read through
  `playerModes(...).current()`). They sit above the held row's verbs.
  A one-shard page hands the HUD the player's mode. A grid stay
  doesn't yet, so it lists the row as waiting.

## HA14: a strike's pull

- An item attack's `pull` draws the creature it lands on toward its
  striker (`strikePull.ts`). It keeps the creature's own impulse
  topped up to `speed` and lets go when the drift that speed still
  carries would cover the rest of the gap to `stop`. It stops after
  `seconds`. A creature heavier than the pull's `mass` (its species
  `mass`) stays. `lighter` moves the creature only when it weighs
  under a player (80 kg).
- The player's own half isn't run: that's `self`, and the player's
  share of `both` and `lighter`. The server never moves a player its
  page predicts, so that waits for the native motor. The pulls ride
  the save as a joined adapter (`host.strike-pulls`).

## HA14: a creature strike's effects

- A `combat/strikes` row's `effects` go on the body a creature's hit
  lands on (`strikeEffects.ts`). The listener is on the room's
  `damage.dealt` and matches the blow's `moveId` to the strike row.
  It uses the same status owner, seconds and seeded chance as an
  item attack's effects. A shard whose strikes name no effects
  installs nothing, so its saves don't change.
- `reflects` and `reflectable` came next (see below).

## HA28: mode verbs on the grid

- A grid stay's HUD now gets the page player's mode too, through
  `pageMode`, the same helper the one-shard page uses. So a mode's
  `verbs` row works in a data cell and in an entered native cell.

## HA28: text fields

- A widget that reads a text state field shows the field's authored
  default. Its privacy must let a player see it. The wire carries no
  words yet, so a script can't change the text until it does.

## HA28 and HA14: slotbar over declared slots

- A `slotbar` draws one cell per slot it names. Each cell takes the
  label and icon from the items section's `slots`. When the item in
  hand (`app.equipment`) has an `equip` naming that slot, its name
  shows on the cell (`data-active`). A slot the section doesn't
  declare stays hidden.
- This is the first reader of `slots`/`equip`. Bag counts on the
  cells, and equip rules (a slot's `max`, one hand item at a time),
  are not built yet.

## HA28: map layers as place.layer

- The `mapLayer` rows serve the `place.layer` read. It gives the label
  of the band the player's feet stand in (`from` <= y < `to`), taken
  from the page player through `pageMode`. A readout can show which
  deck or cave level the player is on.
- The map's own drawing of the layers isn't built yet: a band per
  floor, and fog. That stays in the map.

## HA14: reflects and reflectable

- An item attack with `reflects` turns back each `reflectable`
  creature flight in its lane (`StrikeProjectiles.reflect`, through
  `host.reflectFlights`). The lane uses the blow's range and width.
  The flight is aimed back at its causer at its own speed. From then
  on it flies for the player who turned it and meets creatures, not
  players.
- A strike row's `reflectable` reaches the strike spec through the
  row spreads the brain mappers already do. A turned flight saves its
  `by`, so a resume keeps it turned. A save made before reflects
  stays valid, since `by` is optional.

## HA28: quest reads

- A story's chapter line serves `quest.step`, `quest.count` and
  `quest.count.max` (`serveQuestReads`). The step is the active
  chapter's objective line with its counter filled in. A quest chip
  or readout widget can now follow the story.

## HA28: activity reads from the race clock

- A running race serves `activity.timer` (seconds since its start
  tick) and `activity.laps` (its current lap). Both come from the same
  owned lines the race clock draws, so a declared chip can show a
  race. `activity.score`, `wave` and `waves` have no owner yet.

## HA28: normal plates

- A normal-rank `plate` sets how far the creatures' head bars show
  (`declarePlateRange`). The engine's 60 m stays when no plate is
  declared. Its `level`, `con` and `status`, and the elite and boss
  plates, still wait: the page has no creature levels or status feed
  yet.

## Pin shard-format 0.93.0

- The API serves 0.93.0 (api-server v0.41.10), so engine pins it.
  0.93.0 adds HA7 `look.style`, HA11 `models/library` and HA9
  `climate`. All three migration steps are `affects: []`, so a cooked
  preparation stays good. That makes the cook record a same-output
  declaration at 1.39.0, not a bump (`cookVersion.ts --same`).
- Typecheck is clean against it. The engine reads none of the three
  new sections yet. They are the next E steps: lower `sceneMask` and
  `worldField` and merge `GRAPH_STYLE_OPS`, read `models/library` and
  add its asset admission checks, read `climate`, and look up atlas
  icons in finds and finishes against `ui/ui` at folder admission.

## HA7: the style ops lower

- The graph lowering takes `GRAPH_OPS` and 0.93.0's `GRAPH_STYLE_OPS`
  as one table. The format can now merge the two (its half of the
  step); the engine's spread then does nothing and can go.
- `sceneMask` reads one channel (ink, glow, id, wet as r, g, b, a) of
  a new host target, `mask`. `worldField` samples a field's cells
  through its world rectangle (`x0, z0, x1, z1`), from two uniforms of
  a new source, `field`.
- Left: nothing writes or lends them yet. The mask target needs the
  materials' `surface['mask.<channel>']` writes (an MRT draw) and the
  post pass binding it; the fields need an owner that bakes or stamps
  `look.fields` and lends cells and bounds. Until then the mask reads
  zero and a field's cells are unbound.

## HA28: atlas icons in blobs

- `quests/finds.json` and the `held/finishes` cards may name an atlas
  cell (S81), but the format cannot see into a blob. The engine looks
  them up at admission (`undeclaredAtlasIcons`): a cell no `ui/ui`
  `icons` row declares refuses the finds install or the finishes
  prepare, naming the refs. Fixed glyph names pass.

## HA11: model library files at admission

- A checked folder admits `models/library` only when every file its
  rows name is a product file: the source GLB, lod levels, far form,
  shadow proxy, mesh colliders and card images
  (`modelLibraryFiles`). A missing one refuses with the row and part.
- Left: the GLB checks that need bytes (magic, named meshes, the
  declared vertex channels, socket bones) and the draw itself (lods,
  far forms, proxies, sockets, colliders). The SDK must emit each
  named file under the name the row uses, or admission refuses.

## HA9/HA28: weather channels and reads

- A material graph's `{ day: 'weather.<id>' }` key reads the page
  weather's channel: the five built-in (overcast, rain, wet, wind,
  fog) and, by id, a channel the weather program carries. It sits at
  rest (0) while no weather serves it.
- The page weather serves the HUD's `weather.state` and
  `weather.intensity` (the rain channel) for its life.
- Left for HA9: the climate itself (cells and curtains, holds,
  strikes as `weather:strike`, wind, lifts, the cover map, declared
  channel rests and sky keys, `weather:state`) and weather in the
  world-phase read.

## Pin shard-format 0.94.0

- The API serves 0.94.0 (api-server v0.41.11). Engine pins it after
  the 13:00 cut, as the coordinator asked. Every 0.94.0 step is
  `affects: []` (spawn `time` stays read until the engine reads
  `night`), so the cook record is again a same-output declaration at
  1.39.0.
- The section-host table names `world/pages` and `player/levels` with
  no host yet. Next E steps: HA15 camps, population row, attack
  budget, leash modes, conditions, least wind-up, burrow and breach
  (the named population files stay the fallback); HA12/13
  `world/pages`; HA30 `player/levels`.

## Pin shard-format 0.95.0, and the release race

- The 13:00 train held at the cook prefill: "migration chain
  mismatch" for brasscap-mesa, because the API had moved to 0.94.0
  and main was on 0.93.0. The cook's chain must match the API's, so
  every API format bump holds the train until engine pins it.
- 0.94.0 landed (363289f06) and turned main red: its runner sweeps
  the repairs again after an apply, so `cook-provenance` counted two
  asks. Fixed forward in 01a8fa614.
- Then the API moved to 0.95.0, so 0.95.0 is pinned too. Its HA20
  and HA17 steps are `affects: []`: a same-output cook record at
  1.39.0. `actors/senses` joins the section table unhosted.

## HA30: the player/levels reader

- `src/shared/game/systems/playerLevels.ts` reads the row: the level
  (held at `top`), its band, the XP into it and to the next, the con
  colour against a foe's level difference, and each source's XP.
- Left: the engine has no XP owner yet. Awards on kill, quest, find,
  gather, craft and daily, the saved XP, the `progress.level`,
  `progress.xp` and `progress.xp.next` reads, and con colours on the
  normal plate all sit on top of this reader.

## The release hold was the API's stored copies

- With 0.95.0 pinned the train still held: the API's stored copies
  (brasscap-mesa and the open plots) name chain 5959a035…, which is
  formats 0.87.1 to 0.89.0. Engine's chain on 0.94.0 and 0.95.0 is
  d28ea075… (0.93.0: 7db53298…, 0.92.0: a3f46893…). The prefill
  refuses a head whose API copy names another chain, so every pin
  past 0.89 held the train, whatever the API's own format said.
- ha-sdk's api-server v0.41.13 adds a migrate job that re-migrates
  each copy another chain wrote. The train reruns once every head is
  on d28ea075 or an identity row.
