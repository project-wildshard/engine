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
