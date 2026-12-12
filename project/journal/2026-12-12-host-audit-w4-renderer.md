# HOST-AUDIT W4: a forest page without its floor (lane w4-renderer)

The floor cover was the one part of the forest page reader no generic row could take: a baked list of
small plants drawn with an appearance book's look. Format 0.112 (plan/w4-renderer) lets the page leave
`ground` out, and lets `world/scenes` surfaces carry the look properties (alpha cut, roughness, depth
offset) the appearance used to set. This side reads both:

- the forest page reader skips its ground when the page has none, and its lanterns take their glow
  texture from `lanterns.appearance` instead of `ground.appearance`;
- a surface's `lookProperties` go on its own mapped material, and a surface that sets them on the shared
  unmapped look is refused (it would change every user of that look).

Both fields are read loosely, so this typechecks on the 0.111 pin as well. Proven by a zone switch that
moves its floor into scene placements: tick-equal on every leg of its port harness. Still the zone's own:
the page kind itself, cabins (they need view modules), lamp maps and the cave.

## The floor's three gaps (lane w4-renderer-2)

The scene-row floor drew the same picture at three fixed cameras, but three things had quietly stopped moving. The
undergrowth graph's back-light tint (`sunTint`) was a param the cover field wrote from the sky rig every frame; in scene
rows nothing wrote it, and the graph reads it in the ambient stage, where `sunColour` can't run. Its fade read the
camera where the field fed it the player. And its copies were culled one by one, where the field tested 32 m cells and
kept to the trees' tile ring.

None of that wanted a new reader. Two graph inputs, `keyLightColour` (the world sky rig's key colour, read live) and
`viewerPosition` (the player, or Explore's free camera, written late each frame), are shared uniforms like the fog's,
served by the world session (`world/viewInputs.ts`). A scene placement's cull takes `cells` and passes it straight to
the celled culler, which now also honours a placement's resident tiles. The zone's graph copy reads the two inputs in
place of its params, its fade is the field's own `[far, min(25, far * .3)]` again (it had grown by the cells' 2 m), and
its placements cull by the field's cells.

## Movers that name their own owner (HA13)

Driftwood's `world.movers` plan row only said which scene object or chain each mover poses. That belongs on the mover:
a `world/movers` row may carry `view` (format 0.112), and the plan admission adds the movers feature from those rows
when no plan row names it, so a zone stops writing the one-zone kind.
