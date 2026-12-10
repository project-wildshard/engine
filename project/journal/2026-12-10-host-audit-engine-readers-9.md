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

Landed as 4ff457a83.

## The coordinator's three answers (HD2: migrate the minimum)

- HA28 `shop` tab: deferred. No zone has one today, and a shop is a
  trader's (its `view` closes it away from the counter), so what a
  menu tab would open is a new feature, not a replacement. A tab row
  naming `shop` is now refused by name (page rows and a grid stay's),
  instead of quietly adding nothing.
- HA14 multi-equip: deferred. None of the 27 pinned products' `combat/items`
  declares a `slots` table, an `equip` row or `arms`, so nothing
  would read it. The engine has no equip-slot owner; it comes when a
  zone's data needs one.
- HA11 colliders: the engine stands a library row's colliders per
  placement from the row itself, on both sides, in the registry's
  shapes (box) only; sphere, capsule and mesh are refused by name
  until a zone needs them.

## HA11: placed library rows stand their colliders

- `libraryColliders.ts` (shared): for each `world/scenes` placement
  naming a `models/library` row with colliders, one declared collider
  per copy (`library.<placement>.<copy>`), each row box in the world
  under the copy's pose (a matrix, or yaw, pitch, roll and scale
  composed YXZ, as the page places it). A placed row's sphere,
  capsule or mesh is refused by name.
- They ride `installShardfileColliders` with the props, so the page
  (`client.ts`), the server's simulation and a native plan that
  stands its own solids install the same set, and the continuation
  keys and the declared-id check count them. No cook writes them;
  `libraryCollider` (the page's shape list) stays for when a zone
  needs the other shapes.
- Not wired: the grid's region shells (they stand far regions'
  props for prediction) and a native plan whose `collision` host
  stands its bake (its solids are the bake's). A zone placing a
  library row with colliders on either path needs that step first;
  none does today.

## Fix forward: main red at 36610d4e0 (wasm-v2-count)

- `test/wasm-v2-count.test.ts` held the H2c split candidate to "never
  bills more than regions". Nalati r14's v2 module (pinned in
  d8a974ed4) bills 12571 under the split against 12358 by regions at
  init: a run re-entered in a loop pays each entry. The candidate
  isn't the shipped pricing, so that was a hope, not a law. The bound
  is gone (the never-under-bills checks stay) and the note keeps the
  numbers.

## Left, for the next session

- v0.1.135 cuts at 13:00 UTC (the window opens then) from the newest
  sha with a green full `ci`; it carries bdfe4a2e9 (in main since
  94b89cf72) and this session's lands.
- HA17 deck: a deck is a follow mover, and the motor already carries
  feet on any kinematic body (`CharacterMotor.carry`), so standing on
  it works. What no one reads yet is the follow driver's `carry`
  (riders keep its momentum when they leave) and `clearance` (head
  room over the deck): a motor change both sides run, so it needs
  the sim-players parity proof with it.
- HA18 `persist`, HA7 `view.worldField` (106) as before.

## Fix forward: main red at 4ff457a83 (glsl-identity)

- The HA7 commit added `mask: null` to every lowered program's
  outputs, so every shipped graph's recorded program hash moved,
  though no shader text did. `mask` is now absent unless the surface
  writes one; the shipped identities match again.
