# HOST-AUDIT engine readers, sixth session (2026-12-09, lane ha-engine)

Engine v0.1.131 was live on shard-format 0.95.0, with 0.96.0 on npm and
the API still on 0.95 while ha-sdk moved it. So the session started with
the rows that need no new format: the pages' renderer half and the
collider filter, then the creature and mount leftovers.

## HA12/HA13: the collider filter and the page's view

- HD39 says one collider set. A step on a backdrop page, or on a page
  with `collide: false`, now adds nothing on either side:
  - the page's scene build registers the step's pieces with no
    colliders (a published `colliders` binding is empty too);
  - the server's bake install takes `uncollided` and skips a solid whose
    `ownerId` is `piece:<id>` for one of those pieces. The ids come
    from `ScenePageIndex.uncollidedPieces(steps)`: each registry row,
    alone or `<row>.<repeat>`, as both sides already name a piece
    (side-parity matches `piece:pier` to `pier`). A `declared:` owner is
    never skipped: a script may look it up.
- A page's shadow rules set a registry row's meshes' flags by its tags
  when the scene builds. The `proxy` (a library shadow model) is left
  for HA11's drawing.
- `scenePagesView.ts` runs once per frame on a page that declares pages:
  - standing in a layer hides the scene roots of the pages on the layers
    it hides, and the sun's disc when the layer hides the sky;
  - an interior lays its fill light over what the day clock wrote this
    frame (colour and intensity), puts the key light out when `sun` is
    off, and gives both back on the way out. It's the same keep-the-
    writer's-base trick the roaming fight's dimming uses, so a clock
    that writes every frame and one that writes once both come back;
  - cover answers `weather.indoors`: an `indoor` page, a cave, or an
    interior that mutes all weather or `rain`. The forest weather's rain,
    beds and painted sky already read that ask.
  It costs one scan of the near pages (boxes, smallest first) a frame
  and writes nothing while the eye stays on one open page.
- Left: a backdrop's `model` and distance band (drawing a library model
  is HA11's), exits as portals or fades, an interior's `look` and
  `lampMap`, scatter (G28) and lamp maps (G30), which are designed, not
  shipped.
