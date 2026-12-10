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
