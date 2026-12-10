# HOST-AUDIT Wave 2, lane w2-generic (engine)

Branch `plan/w2-generic`, a scratch clone (`engine/tmp/w2-generic/`,
the engine's worktree cap is full).

- HA29 lands ahead of the window: `postedEncounters`, lane
  w2-driftwood's reader (`plan/w2-driftwood` 9a59eb71c, its HA29 hunks
  only, the camp half stays on that branch). An encounter row with no
  `respawn` (format 0.110 makes it optional) retries at the
  `world/waypoints` respawn post that names it; neither refuses the row
  by name. Additive: on the 0.109 pin every row names its own, and that
  row is returned as is. (This lane had built the same reader; the
  coordinator kept w2-driftwood's and dropped ours.)
- Proof on the five users' built products (sdk 0.10.5): nine
  encounters (Dunes 1, Far Reach 1, Mirror Salt 2, Stranger 4,
  Driftwood 1). Each runs twice, the row's own respawn against the
  row with it dropped and only the post: two players in the arena,
  the fight engaged (a summoned one armed by hand on both), the boss
  kills one, 600 ticks on. Every player's pose and the fight's snapshot
  are equal on every tick, and the fallen stand within 0.03 m of the
  post. Stranger's product carries no posts: the proof took the ones
  the upload's `ha29-spawn-posts` repair writes, and its port needs a
  rebuild on an sdk that writes them first.
- HA6/HA7 looks, read loosely ahead of 0.110. A painted look with no
  `look.clock` takes the first `world/days` row's clock, and one with
  no `look.light` the `look/look` style's painted preset, drawn under
  the engine's own GLSL names (`painter`, `WS_NO_PAINTER`), since the
  preset carries none (`paintedRows.ts`). A toon look with no
  `sky.day` or `sky.cycleSeconds` takes the row's (`toonSkyDay`, over
  `toonSkyOf`, as the page's toon dome already drew it) on the server's
  clock, the `day.toon` host and the page's toon sky.
  `installDeclaredEncounters` keeps each row's respawn through the
  parse, so engine main typechecks against 0.110's optional respawn
  (it refused w2-driftwood's format push).
- Proof, engine linked to the format branch, the upload's repairs run
  on the built products (scratch harness, not committed): Driftwood's
  server day over 3600 ticks equal every tick between the repaired
  look with and without its own day (and between as built and
  repaired). Dunes and Far Reach: the painted light's GLSL equal after
  the rename, the numbers equal, and the clock from the row within
  4e-15 h of the look's own over two days of 1/60 s steps, no phase
  apart (Dunes held: its row is `fixed`). No frame capture yet: that
  is the zone lane's staging walk.
- Format main's pre-push typechecks engine main, so an engine reader
  that only reads loosely is not enough: the engine must also
  typecheck with the new optional types. Checked against both format
  branches linked and the 0.109 pin.
- The format push's engine typecheck (a clean copy) still found engine
  reading a toon sky's `day` and `cycleSeconds` as required, in
  `toonSkyOf` and two parity tests. The earlier "typechecks against
  the branch" was tsc's build cache under `.tsc-layers`, which did not
  see a relinked `node_modules/@wildshard/format`. Clear that cache
  before trusting a relinked check.

## Second session: HA22 directors by name

Branch `plan/w2-generic` again, a fresh scratch clone
(`engine/tmp/w2-generic-2/`).

- The director reader opens the file a row names. Format 0.110
  (`plan/w2-format-generic`) admits `directors/<id>.json` and
  `scenes/<id>.json` by pattern, and lets a row name its director:
  `quest.composition`'s `director` is `true` or a file, and a
  chapter's rows carry an optional `director`. `namedDirectorFile`
  reads both loosely (a row naming none, or `true`, reads
  `directors/main.json`), so on the 0.109 pin nothing moves.
- Why a row names it: the reverted format commit (982502d9) admitted
  `directors/finale.json` while the engine read only `main`, so a
  director under any other id would admit and never run.
- Proof, format branch linked (scratch harness, not committed): the
  two director users, the island's chapter and the forest's quest
  composition, each boot twice, as shipped and with the director moved
  to `directors/finale.json`, `directors/main.json` refusing to open
  and the row naming the new file. 1800 ticks with a player in: the
  pose and every quest-book part (the chapter's stage lane among them)
  equal on every tick. Typechecked against the 0.109 pin and the
  linked branch, `.tsc-layers` cleared each time.

## Second session: HA9 eased fields on the one weather

Two zones' eased `weather.fields` (the dunes' `dusk`, the fen's
`glowfen.glow`) move onto a climate channel by format's repair (held,
`plan/w2-format-weather`). The engine half, additive (no pinned
product has a plain climate row, a linear channel or a channel field):

- A channel with `easing: 'linear'` steps `ease` units a second, the
  old `easeField` law, bit for bit (`climateLinear`).
- On the model's first step a held channel snaps to its hold, as a
  page snapped its fields on entering; an unheld one eases as before.
- A native world (the dunes are one) installed no plain climate at
  all: it now runs a plain row's climate when its plan publishes no
  weather host, on the plan's own day.
- The page writes a channel's `field` to that declared field
  (`sceneScalar`), so `light.emitters` and the painted look follow it;
  the old `weather.fields` yields a field a climate channel writes.

Proof (scratch, format branch linked): each zone's repaired product
boots in a dedicated room, the beat's flags fall one at a time, and
the climate channel equals the old `EasedFields` every tick for 6000
ticks (dunes 3003 changes, fen 326); a world entered with the beat
done reads the end value from its first step. Not proved here: the
page's frame (the emitters and the painted look reading the written
field), and the carrier row's weather rows on the wire.
