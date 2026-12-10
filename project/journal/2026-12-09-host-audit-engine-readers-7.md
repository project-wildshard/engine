# HOST-AUDIT engine readers, seventh session (2026-12-09, lane ha-engine)

Engine main at a9844b3cc carried the 0.96 pin, HA9's climate reader and
HA18's arenas, but main's `ci` hadn't finished green since the pin:
each push cancelled the queued run. So the session waited on one green
run to cut v0.1.132, and built in the worktree meanwhile without
landing (a land would have cancelled that run again).

## HA18: mover arenas

- A `mover` arena rides its native `world/movers` row. Its `at` is in
  the mover's frame: each step the fight's centre is the mover's pose
  applied to `at` (YXZ, as the mover's body turns). A fight on a deck
  follows the deck; a player left behind is out of the arena, and a
  `left` reset ends the fight.
- The pose comes through the fight ports (`fight.mover`), read from the
  movers runtime. A mover arena whose mover isn't there is refused by
  name at install.

## HA7: the graph probe knows the style ops

- Format 0.98 spreads `sceneMask` and `worldField` into `GRAPH_OPS`, so
  `graph-glsl.test.ts`'s walk over every op meets them. The probe now
  gives a `field` rule a world x, z and names a mask channel (`ink`) or
  a field. It passes on 0.96 (where neither op is in the table) and on
  0.98 (checked against the format checkout), so it lands before the
  pin.

## Format's two asks before 0.98: scripted fights and quest givers

- A `scripted: true` encounter is refused by name at install. Format
  0.98 says such a fight waits for its decision row to begin it, but no
  ABI id names a begin verb yet. Engine would otherwise start it when a
  player walks into the arena.
- A quest's `giver` is read. A quest with a giver starts only after the
  player finishes a conversation with that dialogue: the talk raises
  `#given:<quest>` on the player's book, and lowering adds it to the
  quest's `startWhen.all`. A giver with no `startWhen` used to start at
  once. Each player keeps their own flag.
- Both read the raw row, so they land on the 0.96 pin. 0.96 has neither
  field, so nothing changes for a shard on 0.96.

## HA7: world fields get an owner (the field feed)

- Every graph that samples a field (`worldField`) now binds one shared
  pair of uniforms per field id, the cells and the world rectangle,
  the way the wind's are shared (`render/graph/worldFields.ts`). Before,
  each program got its own null texture that nothing could fill.
- `WorldFieldCells` holds a field's RGBA8 cells. Each channel starts at
  its `rest`. A write keeps whichever value is further from rest, and
  a written cell relaxes back over `relax` seconds. Only written cells
  are walked, and the texture uploads at most ten times a second,
  only while something is off rest.
- The page installs `look.fields` (`worldFieldsView.ts`). A `bodies`
  field is stamped each frame by the player and by every living
  creature and player the wire carries (`wirePage.bodies`). `bake` and
  `script` fields are lent at rest for now. Reading a baked file needs
  its byte layout from the format, and script writes need an ABI id.
- A page without fields installs nothing.
- Left for HA7: the mask target (an MRT draw of the materials'
  `surface['mask.<channel>']` writes, bound as the post pass's `mask`).

## HA9: the one-shard page's climate reads cover

- ha-engine2 left one line for this lane's file: the one-shard page
  mounted the climate view with no cover, so rain fell under roofs.
  The page now passes `climateCoverPorts` with its own sections (tag
  volumes, placed shelter) and its followed movers as anchors, the
  same reads a grid stay lends.

## v0.1.132 held at staging zone entry

- The train held at staging go-live on zone entry: open-plot-0-2
  (coral drift) never reached play as a source, 3 runs of 3. The page
  sat on the "zone updating" card. Staging's rooms report coral drift
  at bytes 2c2461b7 while the build bakes the pinned upload 5
  (4396da4d), and the placement file has no row for it, so the page
  can't follow the rooms (`placedCells.ts` cookContent).
- Live staging on v0.1.131 fails the same way: a same-seed smoke there
  lost 5 open-plot sources. So the hold is staging's zone state, not
  this release's code. Reported to the coordinator. The train resumes
  once staging's coral drift matches a cooked upload.

## The pins catch up with today's uploads

- The cause, found by the coordinator: ha-sdk uploaded new heads
  today, and the pin path (shard-sweep, then shard-pin per revision)
  had not run since 06:55Z. Every one of those uploads was unpinned,
  so the build baked the old bytes while staging's rooms ran the new
  ones. Production on v0.1.131 was checked and is fine: coral drift,
  glowfen, ember forge and mirror salt all reach play in 18-20 s.
- This batch carries the first ten pin branches, cherry-picked onto
  one line. Their `staging.json` conflicts kept the line's own copy,
  and `pins.ts refresh --channel staging` then confirmed it matches
  the live release. The other ten open plots wait on the prod cook's
  indexes and ride the next release.

## The 0.99 pin, held until the API serves it

- Format 0.99 skips 0.98 on the API. Pinned here first, so the asks can
  be built against it, and landed only once the API moves (the
  format-api-gate would refuse it sooner).
- 0.98 dropped `boss.held` and `held.claims.enter` from the feature
  sides. With nothing left that declares them, their server keys
  (`heldBoss`, `grapple`) leave `SERVER_INSTALLERS`. The grapple itself
  still installs from its row; it just no longer registers a server
  half that no feature asks for.
- A quest event goal now has to name a declared `quests.events` entry,
  so the counted-goal test declares `ping`.
- The cook records a same-output declaration at 1.39.0: the golden
  cook is byte-identical on 0.99.

## 0.99's asks, read

- Weather events 24 and 25. A decision row hears `weather:state` as
  [row, state, cell or 0] and `weather:strike` as [row, strike, x, z],
  by the weather catalogue's handles. A name the catalogue lacks drops
  the event instead of sending a 0 that would read as "none". The
  decision contract carries the weather catalogue when it has one, so
  a continuation cut under another catalogue is refused rather than
  read with moved handles. That has to land with the routing, which is
  why both are in one commit.
- `weatherShare` reads only a state. A handle that names a row, a cell
  or a strike is refused (the row fails) instead of reading 0.
- The quest `weather` and `weather.strike` triggers. The server's
  events now name their players: those inside a cell when it turns,
  and those a strike lands on (in reach, out of cover when
  `sheltered`). A row turn raises on everyone, a cell turn only on
  the players inside it. Strike landing reuses the same list as the
  hit, so the two can't disagree.
- `happening` binding. It is refused by name when the table doesn't
  declare that happening, and is active while the happening runs.
- The `follow` driver (HA17's deck). Each tick the native mover takes
  its body's pose (a single-body spawn or a runtime actor, by name)
  after the common twelve inputs. It sits `offset` in the body's frame
  and faces the body's yaw plus its own. With no body it holds and
  reads disabled. It keeps no state, so a restore re-poses from the
  body on its first step.

## 0.101 instead of 0.99

- The API goes straight to 0.101.0, so the held pin follows it.
  0.100 and 0.101 only add things (camp parts, items.arms, setting
  write-back, field layout, variant far images). The engine
  typechecks against 0.101 unchanged, and 239 related test files pass
  on it. The cook again records the same output at 1.39.0.

## Landing 0.101 with the open-plot pins

- v0.1.133 went live on both channels at 01:04Z. The train paused
  once at 00:44Z on "Could not run gh release from the release
  checkout" with no stderr; rerunning release-now resumed past it,
  so it looks transient.
- The API now serves 0.101.0 (api-server v0.41.15). The held pin and
  the readers land together with the ten r5 open-plot pins (ember-forge
  through sky-harbor). The staging pin refresh had nothing more to add.
- The first land stopped at check:page-events. The quest table's two
  new weather listeners had no rows. They now name climate.ts as
  their producer, with a debt: no browser flow plays a climate state
  change or strike yet, only the headless tests.
- The second land stopped at lint. 0.101 retires no client kinds, so
  `isLive(kind)` narrows `kind` to never in clientPlan's retired
  throw, and a never value in a template literal is a lint error.
  The fix is to wrap it in String().
- Desert Ruin's r5 couldn't be pinned. Since API dad9508, preview
  reads staging's grid, so preview's catalogue never names a zone
  that staging hides. The fix the coordinator chose is data: staging's
  grid will carry production's hidden placements. pin-shard's SF24
  comment now says so, and Desert Ruin stays on its old pin until then.
- Update: staging's grid now mirrors production's hidden placements
  (api-server project/journal/2026-12-10-staging-grid-hidden-plots.md).
  Desert Ruin pinned from staging like any other zone, and its r5 pin
  branch rides this batch. Thin Ice follows after its upload.

## Handoff

- HA28 setting write-back: this is more than a reader. The engine
  doesn't draw the `setting` widget at all. widgets.ts lists it in
  `waiting`, and nothing writes even its base `writes` string field.
  The write-back (an `index` player field, option flags) needs the
  widget first, plus a client-to-authority write of a declared
  player field, which the protocol doesn't carry yet.
- Still open: HA18 (persist, mover arenas, scripted fights), HA17
  (riders, saddles, deck), HA12/13 (renderer and collider filter),
  HA14 (arms from `items.arms`) and HA11 (cook colliders). The camp
  and senses halves went to ha-engine3.
