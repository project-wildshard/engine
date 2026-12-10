# HOST-AUDIT engine readers, ninth session (2026-12-10, lane ha-engine)

Started at 03:12 UTC, twelve minutes after the release window shut,
so v0.1.135 waits for 13:00. Main sat on 94b89cf72 (the v0.1.134
merge-back) with its full `ci` pending. No `plan/pin-*` branch on
origin is newer than its pin.

## HA28: the wire arm is format's

- `@wildshard/wire` lives in shard-format (`packages/wire`, tags
  `wire-vM.m.0`, WR14's lock diff and `wire check`), so the `setting`
  act (arm 12: widget id and option place, u8) is a format wire minor,
  not an engine cut. Told the coordinator. The page send and the
  Codex round-3 list wait for that 1.6.0.

## HA7: the scene-mask target

- Every graph material can draw a mask variant: its vertex stage and
  discards, unlit, writing the four channels as one RGBA (clamped 0
  to 1, an unwritten channel 0; a graph writing none writes 0). It is
  built at the first mask pre-pass that draws the graph, so nothing
  is made for a shard that never reads a mask. Each material draws
  its own copy (`classicMaskMaterial`) carrying its shader patches (a
  streamed or clipped draw's transform), its maps, tint, cutoff, side
  and depth state.
- `GraphMaskPrepass`: when any post pass reads `sceneMask`, the stack
  draws the scene once more into the mask target, every graph
  material as its mask and every other opaque mesh as "no mask" (an
  opaque zero blend: 0 everywhere, depth written), so the frame's
  occlusion holds. A blended material writing no mask, a stock
  cut-out (`alphaTest`) material and stock points, lines and sprites
  are left out through a `visible: false` stand-in, never by hiding
  the object, so what hangs under them still draws. The texture goes
  to every pass that reads it (`setMask`); the pre-pass fades off at
  weight 0 like the normal one, and the renderer's target, clear
  colour, shadow flags, background and every material come back.
- The grid's draw guard judges a draw by its material, so it would
  have taken a stand-in for a replacement and released a clip
  variant. It admits draws while `drawingMaskPass()` (its own small
  module, so the guard doesn't load the post passes).
- Costs nothing for a shard that doesn't use it: no variant is built
  and no pre-pass runs, and the shader cache key is unchanged.
- Known: a stock cut-out mesh hides no mask behind it, and the
  variant reads meshMap through the depth path's uvs (as the shadow
  depth variant already does).

### Codex round 1 (nine findings)

- Fixed: the grid guard; streamed and clipped draws lost their
  patches; an invisible writer drew; polygon offset was dropped; the
  zero occluders sat in the transparent queue (they could erase a
  coplanar writer); a skipped point hid its children; a clone read
  the template's tint; cleanup skipped the target, the shadow
  `needsUpdate` and a throw part way through the swap; `copy()` kept a
  stale mask draw; the target was disposed twice.
- Kept, said above: stock cut-outs left out; the depth path's uvs.

### Codex round 2 (eight findings)

- Fixed: the grid's `material` observer also took the swap for a
  replacement (it now waits out the pre-pass too); the variant kept
  the source's `depthWrite` and `colorWrite` off its defaults, and a
  depth-only stock draw stays itself; the codec holders were shared
  with the colour draw, whose codec caches what it wrote, so the mask
  draw has its own; an outline hull (a graph draw with no template)
  is left out instead of drawn flat by the stock occluder.
- Kept, said here: a stock material's own shader patches (a coarse
  tile's quadrant discard) don't reach the zero occluder; a patch
  added after a material's first mask draw isn't picked up; the
  variant is built unfogged and unlit, so a mask or discard reading
  `fogColour` or a flat-shaded normal reads the variant's; coplanar
  writer and occluder sort by the stand-ins' ids. None of these meet
  a shard today (no zone writes a mask yet); the Z step's walk shows
  the first that matters.
