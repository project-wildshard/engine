# HA12: the floor nobody placed (lane floor-play)

Written by: Claude (agent), lane floor-play.

Pine's `floor` switch drops its forest page's `ground` and writes the six floor kinds as celled `world/scenes`
placements. On 0.1.144 a play page drew none of them (pine-r2, staging r29), so Pine turned the switch back off.

The cause was not the grid path or the view inputs. Nothing ever placed those rows. A forest page tiles its landmarks
and props, which it names in its own rows; `world.scenes` steps aside for a forest page; no assembly, entry or weld names
the floor. So the 12 placements were admitted, published and never tiled. The report that Explore drew them doesn't hold
on today's engine: a fresh Explore of the floor build at the hamlet camera has no undergrowth mesh either. The tufts in
that picture are the grass.

The fix: a forest page with no `ground` of its own also tiles the placements no host has placed that cull by cells
(`cull.cells`, format 0.112). The floor cover is the only user of those. They go after the props, on the same ring.
`tileForestPageWorld` holds the page's tiling, so a test can drive it with that zone's rows
(`test/forest-page-floor-cover.test.ts`). It failed first, with the floor rows missing from the tiled set. A page that
still draws its ground is unchanged.

Checked on a local play page (engine worktree, Pine built with `WS_HA_PORTS=floor`): at the spawn all five kinds near
the path have copies (fern 512, shrub 351, litter 485, pebbles 288, moss 265), and the ferns show in the frame.
