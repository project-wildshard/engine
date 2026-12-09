# HOST-AUDIT, second engine lane (2026-12-09, lane ha-engine2)

A third lane, beside `ha-engine` (Phase B/C readers, releases, the
format pin). This one takes the leftovers of HA3, HA5 and HA27, then
the HA9 climate reader. It lands on main and rides ha-engine's
releases; it cuts none.

## HA27: the last v0/v1 words

- Two tests still built `abi: '1.0'` rows with no pinned bytes:
  the server's view-row filter and the return document's schema. Format
  0.96 admits a `'2.0'` view row, so both are on `'2.0'` now, same
  assertions.
- Comments that called a guest "v1" when it is a decision guest on
  ABI v2: the pasture raid, the decision module's scratch, page life,
  calibration rows, the Pine elite test, the quest parity fixture. The
  worker-folder test's name said it ran a v1 section; it runs the v2
  guest the folder swaps in, so its name says that.
- Left, on purpose: the refusal code and its tests (`frozenLegacyGuest`
  builds an `ws_abi 1` module only to be refused), the W17 restore of a
  v0 module's saved memory (old saves still hold one), and the pinned
  return projections keyed on an `abi '1.0'` input (re-keying them needs
  a sharddev refreeze and changes no behaviour).

## HA3: the comment sweep

- Engine comments named zones as their measuring sticks ("Pine's road
  entry", "Driftwood's 954 draws"). The numbers are the point, the zone
  is not: each now reads "one zone" or names the mechanic, and plan tags
  like DRIFTWOOD-FPS DF8 keep only the row id. Comments only; a scratch
  check compared every file's comment-stripped tokens before and after.
- Batch 1: render, core, models, entities, boot, bag, physics motor.
- Batch 2: the same files again plus audio, ui, world, grid, cook.
  The first pass's scanner tripped on regex literals and missed most
  comments; a parser-based one found 1025 comment names where the
  scanner saw 850. Display names now go through a scratch rewriter (one
  zone / a second zone, kept apart within a comment so a repeat still
  reads as the same zone); slugs, paths and plan files by hand.
- Batch 3: grid, shardfile, ui, physics, loot. Jake's quoted QA lines
  keep their words with the zone in brackets ("[one zone] is fucked on
  desktop"); plan tags with no row id (DRIFTWOOD-TOP10 row 1) keep the
  row.
- Batch 4: the long tail of one- and two-name files (sim, loot, quest,
  explore, settings). Usage examples in JSDoc take `<slug>` where they
  named a zone's slug.
- Batch 5: one-name files across server ai, cook, audio, input, core.
  Left: comments that cite an identifier that is itself a zone name
  (PINE_PACK_KINDS, PineHollowSfx, PineDayNight in code); renaming those
  is code, not this sweep.
- Batch 6: the rest of the one-name tail (187 files: loot ui, quest,
  shardfile, net, cook). Example calls in JSDoc that passed a zone's
  display name now pass 'Shard Name'.

## HA9: the climate reader

shard-format 0.93 gave the plain `world/weather` row an optional
`climate`. The engine now runs it, and only for a row that declares one,
so every pinned zone stays on what it ran before.

- `shared/game/weather/climate.ts` is the climate itself, pure and
  seeded, over the row's own chain (the engine `Weather`):
  - odds pick the next state through a new `nextOf` on the weather
    profile. It draws from the chain's stream, and only when the state
    being left has odds rows;
  - holds take the highest priority per target (the global state, a
    cell, a channel; the first listed wins a tie). A held global state
    sets the chain's `hold`, and letting go hands the chain back;
  - declared channels ease at `ease`, or snap without it. A built-in
    channel a hold sets is written over the chain's number each step;
  - cells stand in their `states`. The drift folds back and forth
    inside `bound`. The weight fades in over `edge` metres from the
    border, and a height band is hard. The state at a point is the
    heaviest cell's at half weight or more;
  - strikes run their clock only while a player stands in one of
    their states. They fall in a disc round one such player, and a
    flash channel jumps to its top;
  - wind speed is the `wind` channel across `speed`, with a gust that
    swells and falls over two seconds. Lifts rise in their column and
    states;
  - cover is read per `cell`-metre cell from tag volumes (and model
    shelter discs), and kept once read.
- `server/game/weather/climate.ts` steps it after the chain, in the
  same `climate.declared` step. It raises `weather:state` (global and
  per cell) and `weather:strike` on the host bus, and lands a strike's
  `rows.strikes` damage and push on the players within `reach`, unless
  `sheltered` and under cover. Wind push and lifts are impulses fed at
  the impulse's decay rate, so they hold at their speed. Cells, wind
  and the last strike go out as `climate.*` rows; declared channels
  ride the sky's registers, so `hostWeatherChannel` (spawn conditions)
  reads them too.
- `cellWorld` lends the holds' flag reads: a `shared.<name>` public
  bool field, or a `player.<name>` held by any present player. Quest
  holds read the quest flags the way spawn holds do. It also lends the
  `world/tags` section for cover.
- `client/game/weather/climateView.ts` reads those rows on the page.
  It serves `weather.<id>` to graphs and the HUD's weather reads,
  raises the two events on the page bus and steers the world wind. It
  draws each `curtain` as `rings` open walls round the cell, faded by
  the rain of the state inside.

Left, said so in code:
- model shelter has no placements to read yet (HA11 draws library
  rows; scatter is designed only), so `cover.models` reads none;
- a channel's `sky` key needs G2's sky blend stack (HA6's sky drawing);
- the two events have no script ABI ids, so shard WASM can't hear them
  yet: format should add `weather:state`/`weather:strike` to
  `SCRIPT_EVENTS`;
- the old `weather.fields` client feature runs beside a climate until
  HA9's D step deletes it.

### Codex round 1 (NO, ten findings)

Fixed:
- the sky the page reads is the climate's chain when a row has one,
  even when it is not the first plain row;
- holds are read before the chain steps (`hold`), so a hold starting
  mid-phase draws no transition. They set the chain's own
  `climateHold`, apart from a mode's `hold`, which they no longer clear;
- a condition is read against one flag book at a time (the world's,
  or one present player's), so two players' flags never add up. A
  shard with no script lane reads its declared defaults;
- a strike's flash on a built-in channel lifts the chain's number (what
  the wire sends) and fades at 4/s;
- a state named like an object member reads its own values only;
- wind push and lifts top the player's impulse up to their speed along
  them each step. Feeding at the decay rate died in the impulse's rest
  cut-off. A borrowed (embedded) player's impulse is left alone;
- the page sends the world wind the climate's speed under its gusts
  (the world wind gusts on its own), and hands the old target back
  when the climate goes. A page joining a running storm raises no
  state change;
- hold reads no longer allocate per step (one condition closure, a
  counting loop, reused maps).

Left, and why:
- native-assembly cells, the bare headless author worker and grid data
  stays don't install the plain climate. They don't run plain
  day/weather rows today either, so a climate shard is a plain data
  cell, the path it runs on;
- events travel as snapshot rows: two strikes in one tick show as one
  on the page (strikes come at least 0.1 s apart). The script ABI
  bridge waits on format ids;
- the page serves global channel values, not the local cell blend at
  the camera, and rain does not sample cover yet. Model shelter and
  sky keys are as above. Bodies do not read the climate wind.

### Codex round 2 (NO, twelve findings)

Fixed:
- a lift's top-up ran outside every lift too (rise 0 beat any falling
  impulse) and cancelled downward shoves everywhere; it now runs only
  inside a lift;
- a hold naming a `player.` field reads only against present players,
  so `none: ['player.x']` can't pass on a playerless record. A quest
  hold reads the world's flags alone, and each player's book whole in
  a room;
- a mode that pinned a state before a climate hold gets it back when
  the hold lets go;
- climate rows live under `weather.cl.*`, beside the sky's `weather.*`
  rows, out of the `climate.*` names a field could take;
- the page's wind gusts only when the climate declares a gust;
- hold channel ids and the curtains' rain per state are read once.

Left, the same as round 1: ordered events and the script ABI ids,
native, runtime-plan and grid paths, local channel sampling at the
camera and sky keys, cover feeds (model placements, anchored volumes,
rain), bodies reading the wind, and a strike `hit`'s timed effects
(only damage and tags are carried).

### Codex round 3 (the cap; NO, ten findings), quoted

> NO — HEAD drops valid climate inputs, loses reproducible strike
> events, and fails to sustain board lift.

Fixed:
- a climate's `values` for a built-in channel (`values.storm.rain`)
  now overrides the state's number, on the wire and in the curtains;
- climate rows moved to `weather_cl.*`, outside the declared field
  grammar `[a-z][a-z0-9.-]*`, so no shard field can share a row;
- a declared flash channel with no `ease` fades at 4/s, so a flash
  outlives a snapshot;
- parked seats no longer satisfy player-field holds;
- wind push ignores cover (cover is for rain and sheltered strikes).

Left open, for the next E pass on HA9:

### After round 3: two leftovers closed

- a climate hold remembers the state, phase and mode it took the chain
  from. Letting go under the same mode hands back that state at that
  phase. A mode chosen during the hold pins its own state;
- parked seats' quest books no longer satisfy a quest hold, and with
  no one standing a quest hold reads the world's flags.
- a lift now also cancels a lifted player's falling speed each step.
  Before, gravity spent the rise: a test player standing in a 4 m/s
  column fell 1.7 m in 3 s, and now rises more than 8 m. A ridden,
  carried or locked player keeps its own velocity.
- a hold on a player field the kit projects (a light's `lit`, a
  lever's `taken`) reads the kit's live line (`KIT_OWNED`), not the
  script record.
- strikes ride a ring of the last four (`weather_cl.strike.<slot>.*`,
  slot = serial mod 4), so two strike rows falling in one tick, or a
  page that missed a snapshot, still hear each fall in order. A state
  change that reverses between two snapshots is still unheard; the
  script ABI bridge still waits on format ids.
- the wind row is the server's gusted speed, and the page's world wind
  takes it with no gusts of its own, so `gust.every` steers what the
  page shows as well as the push.
- the page reads channels and the state where its camera stands: the
  heaviest standing cell there pulls each channel toward its state by
  its weight (the shared edge and height rules, as the server's
  `channelAt`), and names the state at half weight or more. Graphs and
  the HUD see the squall the camera is in. Sky keys (`channel.sky`)
  are still unbound.

## HA3: a second comment sweep

The first sweep skipped files ha-engine touched in two days. With
lands held for the release, I swept the 14 baseline files nobody
touched in 24 hours, plus Inventory's and extras' dead symbol names
(`PINE_PACK_KINDS`, `PineHollowSfx`, both gone from code). One code
hit was a false pair: streamedCover's `-far`, reach` read as a zone
name, so the far key is a named const now. Baseline 462 → 415 names
in 143 files. Every file left is one ha-engine is moving, or a skip
path.

## HA5: the hoverboard seam

The motion step called `stepBoard` straight from the engine, so the
engine owned a game's toy: its tuning, its cruise speeds, its hard
landing. Now the engine holds only the seam (`player/boardLaw.ts`: the
state, move, ports and step-out types, a `BoardLaw` of `step`, `top`
and `hardLanding`, and `boardShoved`) and the hoverboard itself sits in
`shared/game/hoverboard/` as `HOVERBOARD`. A world lends it:
`MotionWorld.board`. The page's Player takes `boardLaw` (session
world.ts sets it after bootstrap); a SimHost takes `SimHostPorts.board`.

Why ports and not a `useBoard` like `useWater`: a restore builds its
own host inside the engine (`restoreSimHost`, `prepareSimHostRestore`)
and replays before handing it back, so the law has to be there from
construction. Ports already flow through every restore. The lenders
are the host layer's creation sites (headless runtime, cell world, road
and grid servers, bake worker) and `shardfileSimInput` for the
shardfile hosts; tests that ride lend it too.

Byte-identical: same function bodies moved, same order (`boardTop`
still computes the limit then boost, `boardCapped` after), BoardState
still in the motion state, so saves and wire words don't move. The only
new branches are for a world with no law: `setBoard(on)` refuses, and a
law taken mid-ride drops the rider to foot on that step. The world
reads the law through a getter built once, no per-step closure.

## HA9: leftovers

What the Codex rounds left on the climate, taken one commit each.

- **Other paths.** Only a data cell steps plain `world/weather` rows on
  the server (`installDeclaredClimate` is their one runner). A native
  assembly runs the program row and its day, never a plain weather row;
  a `sim/runtime-plan` world is a native one; the bare headless worker
  runs neither day nor weather rows. So those three stay as they are:
  installing a climate there would start running weather rows they
  never ran. Grid data stays open through `openCellWorld`, so their
  servers already run the climate. What they lacked was the page: a grid
  cell has no data client, so nothing mounted the view. A `climate` stay
  now does (`grid/dataCellClimate.ts`), reading the wire's rows only
  while they are the cell's, and hanging its curtains and reading its
  camera in the cell's frame, a road entry at its offset.
- **Bodies on the climate wind.** Every server reader of the engine's
  wind (native held bows, patrol arrows, herds' scent, the wind elite,
  taming) lives on native hosts, which run no climate; a data cell's
  creature strikes fly with no wind coupling, and its creatures' scent
  is off by design (no scent field). The one data-path body that reads
  a declared wind is a `world/vehicles` sail. It now follows the
  climate while one blows: the climate's heading, and its push in the
  share of the climate's top speed (`climateSail`). The server's
  `VehicleRuntime` reads the host's climate (`hostClimateWind`); the
  driver's page predicts with the wind row the view hears
  (`pageClimateWind`), so prediction and server agree up to a
  snapshot. The getters keep one tuple, so no step allocates. A steer
  mover's sail is left on its declared wind: its stick rides the
  composed lane's numeric ABI, and the wind would be a new input there.
  The page's arrows, grass and clouds already read the world wind the
  view steers.
- **Cover.** `climateCover.ts` reads what cover means on both sides.
  Tag volumes are resolved once, and one that rides a mover is read
  where the mover stands now: the cover map asks `moved` first and
  starts over when an anchor has moved (or come, or gone), so a roof on
  a raft sails off with the raft. A piece anchor has no live reader yet,
  so it covers nothing, as the tag index already read it. Model shelter
  is each `world/scenes` placement naming a `models/library` row with a
  `shelter`: a disc of the row's footprint (a crown by its contact
  shadow, a roof by its colliders) times the pose's scale. No pinned
  zone places a library row yet, so it reads none today, but the reader
  is the format's, not a stub. The map also keeps the last cell asked,
  so the page's camera standing still asks with no string key. On the
  page the view stops the rain it serves where the camera stands
  covered. The grid stay lends it the cell's cover (its followed movers
  for anchors); the one-shard page's mount in `shardfile/client.ts`
  passes none yet, as ha-engine has that file in flight: one
  `cover: climateCoverPorts(...)` there finishes it.
