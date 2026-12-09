# HOST-AUDIT, second engine lane, second session (2026-12-09, lane ha-engine2)

Rows HA11, HA7, HA14 and HA28's engine leftovers, beside `ha-engine`
(releases, the format pin, the Phase B readers). This lane lands on
main and rides ha-engine's releases; it cuts none and moves no pin.

## HA11: the library's GLBs at admission

- The folder already refused a `models/library` row naming a file the
  product does not hold. Now the Node/CI asset validation also reads
  the bytes (`shared/game/models/libraryGlb.ts`, called from
  `validateCheckedFolderAssets`):
  - each GLB a row draws is a glTF 2 GLB with a JSON chunk;
  - the mesh a row, a lod, a shadow proxy or a mesh collider names is
    in its file, as a node's name or a mesh's own name;
  - every declared vertex channel rides each primitive the row (and
    each lod, which draws with the same material) draws, at its width;
  - a socket's `bone` is a joint of a skin in the row's GLB.
- The channel's glTF name was not written down. `aName` (what a graph's
  `attribute` reads) is the custom attribute `_NAME`: glTF wants the
  underscore, and the format's sway already calls its channel `_SWAY`.
  Format should say so in the row's doc comment.

## HA11: library rows draw

- A `world/scenes` placement may name a `models/library` row by id. It
  draws through `place` like every other model (instanced or merged,
  culled, levels by distance, colliders on the registry), so a library
  row costs what a catalogue model costs: two hundred copies of a
  three-part row are three instanced draws (a test says so).
  - `models/modelLibraryDraw.ts` turns a row into a `ModelDef`: the
    named mesh and what hangs under it, moved into the row's space once
    and shared; channels renamed from `_name` to `aName`; the row's look
    graph (`sceneMaterial`, else a lent look), else the GLB's own;
    variants as the model's variants (palette tints the GLB material of
    that name, `parts: false` hides an object and what hangs under it).
  - Levels at the tier's `from`. The far form is the last level: a quad
    turned in its vertex shader (`camera` whole, `upright` about +Y) per
    copy, instanced copies too; an impostor picks its atlas cell from
    the camera's direction in the copy's frame (columns of azimuth from
    +z towards +x, rows of elevation, the image's top row first; format
    should write the row order down). Far forms cast and take no shadow.
  - Shadow `proxy`: the drawn levels cast nothing, and the proxy casts
    through a material that writes no colour or depth.
  - Colliders: box, sphere (ball), capsule (centre, half height, turned
    from +Y to its axis) and mesh (its triangles).
  - `shardfile/libraryModels.ts` loads each file once (the bounded rig
    parser; images as upright bitmaps), for the scene's resident scope.
- A shard with no library, or placements that name none, runs exactly
  the code it ran: the library is undefined and every check falls back.
- Left: lights, sockets, camera fade and contact shadows are read
  (`libraryLights`, `librarySocket`) but have no owner wired.

### Codex round 1 (NO, twelve findings)

Fixed:
- colliders were client-only, so a copy blocked the page and not the
  server (HD39). The model registers none now: the server stands a
  scene's solids from its bake, so a row's colliders must reach play as
  the placement's own `colliders`, written by the cook from the row
  (`libraryCollider` gives the shapes; a capsule with one end is a
  ball, a mesh collider naming nothing throws);
- admission and drawing picked meshes differently. Both now pick by the
  file's own names (`glbPick`): the default scene's nodes, a node name
  taking every mesh under it, else a mesh name. The page maps node
  indices to objects through the loader's associations
  (`loadedMeshes`), so three's renames don't matter. Admission also
  checks a channel's vertex count, two channels on one attribute, and
  refuses skinned or GPU-instanced nodes;
- a library row places `single` or `instanced` only (refused by name
  otherwise): merged and batched draws pose shared geometry in place
  and lose the per-copy frame a far form turns by;
- quantized positions and normals become floats before the move;
- a look graph is never cloned or patched: a graph card stands as
  authored, and a palette tints only the GLB's own materials, found by
  their own names;
- a turning card casts no shadow of its own (the shadow pass would see
  the unturned quad); card rows build their proxy too;
- level distances are the tier's already: `tierScaled: false`;
- a row's reach (for tiles) is its widest level or far form;
- resources: the GLB's geometries, materials and textures, the moved
  geometry, tints and far forms all end with the scene's resident
  scope; a load landing after that is let go at once; a bitmap closes
  with its texture;
- a shard with no library imports none of it (a dynamic import behind
  `has('models/library')`).

Left, said here:
- the byte checks run on an unreceipted folder load. A build receipt
  says the format's asset admission passed, so the check belongs in
  the format's `validateShardfileAssets` too; format should take it;
- the shadow proxy costs one main-pass draw (it writes nothing); a
  shadow-only layer is an engine-wide change;
- a far image is one for every variant; the format says nothing of
  per-variant far forms.

### Codex round 2 (NO, ten findings)

Fixed:
- a GLB with a second scene is refused at admission (the loader keeps
  node mappings for one scene), and a picked node with no loaded object
  throws instead of drawing nothing;
- the primitives a node's mesh became are found down to the next node's
  object, so a node carrying a camera too keeps them; admission refuses
  point and line primitives;
- a key the catalogue or the specimens hold stays theirs: the library
  answers only keys neither has, the same choice for admission, the
  draw-mode refusal, preparation, reach and drawing;
- turned far forms carry `NO_VIEW_MERGE`, so a phone's regional static
  merge never folds their copies' origins together;
- the impostor reads its view through the inverse of the copy's linear
  transform (a sheared pose), and an orthographic camera turns cards by
  its own axis;
- reach covers every level, not just the near one;
- shared resources (the GLB's geometries, materials and textures, each
  once, and what the library makes) are owned through `ownSceneResource`
  on the scene's resident scope, so no one drawn object adopts and
  retires them;
- part toggles read the file's own node names (the loader leaves them
  in `userData.glbName`; three renames `Panel.001` to `Panel001`);
- a mirrored node's move turns its triangles round, so its faces stay
  outward;
- the byte checker loads only for a folder with a library.

Left: the instanced culler still bounds a copy by its near level (a
far form wider than it could cull early at a frustum edge); `place`
owns that bound for every model.

### Codex round 3 (NO, four findings, all fixed)

- An instanced or batched placement of a model with levels and no
  `cull` drew copies outside the resident tile ring: tile compaction
  skipped its empty buffers, then the level culler refilled them. It
  now takes the resident filter, as a culled row does. The coordinator
  held me to "plays and looks unchanged": this is for `models/library`
  rows only (the catalogue says which keys are the library's), so a
  catalogue model with levels draws as it did, and a zone declaring no
  library looks the same.
- A primitive with morph targets is refused at admission (the draw
  flattens vertices, so weights would be dropped).
- A mirrored node negates its tangents' `w` as well as turning its
  triangles, so a normal map keeps the right bitangent.
- The scene's look preparation includes the looks placed library rows
  name (a row's own material, its card's), so they no longer miss the
  scoped pass.

Three rounds done; HA11 lands with the round-2 "left" note above.

## HA28: tab and panel rows

- `tab` rows replace the manifest's `bag.tabs`. With any declared, an
  optional bag tab (finds, pack, feats) shows only when a row opens its
  panel, and the row's title, icon and order dress it (its hint stays
  the engine's, live). A shard with no tab rows keeps the manifest
  filter. A tab opening a declared `panel` row isn't drawn yet: the
  bag's tab host renders fragments, the panel language draws modals.
- `panel` rows join the named panels (`readDataPanels`): the old
  `quests/panels.json` while a shard keeps it, then the rows. A name in
  both is refused, so a half-moved shard can't hold two that differ.

## HA28: theme fonts

- A `theme` row's fonts are admitted font assets (hashes, like a hashed
  icon atlas). `installThemeFonts` loads each as a `FontFace` and puts
  it first: `display` ahead of the engine's `--ws-display` faces, `body`
  ahead of `--ws-mono`, the HUD's text face. The scope's end takes them
  back. No assets at hand (a grid stay without them) or a failed load
  keeps the engine's faces.

### Codex round 1 on HA28 (NO, eight findings)

Fixed:
- the bag read `shardfile` on a page with no product; it reads the
  `ui/ui` section behind `has` now;
- a dressed tab no longer spreads the engine's spec (that read the
  live finds hint at registration);
- a missing `quests/panels.json` is an empty catalogue, rows or none;
  a lookup of a name nobody declared still throws;
- each font install has its own family, holds its token per root,
  and an older theme's end leaves a newer one in place; the token's
  priority comes back with its value; a body font heads `--ws-mono`
  (what `#hud` reads), never `font-family`.

Left:
- the map tab is the menu's own button: a `map` row's title, icon and
  order don't dress it;
- a tab icon naming an atlas cell draws blank if the bag registers
  before the HUD installs the atlas;
- a tab row opening `journal`, `shop` or a declared panel adds no
  button yet, though its rows still choose which optional tabs show;
- a grid data cell hands its HUD the copy's assets only when it
  declares a hashed icon atlas, so a font-only cell keeps the engine's
  faces.

### Codex round 2 on HA28 (NO, four findings)

Fixed:
- font installs are kept per root and token in the order they began;
  the newest live one that has loaded paints the token, whatever order
  the loads finish or the scopes end in, and the last to leave gives
  back the token's own value and priority;
- a quest panel name is looked up as the catalogue's own key, so
  `constructor` is a missing panel, not a definition.

Left:
- the grid shell's bag has no product, so a cell's tab rows don't dress
  it on grid entry (it keeps the legacy filter, as before);
- a theme font the phone's boot defers (`late`) isn't in the retained
  bytes, so it keeps the engine's face; reading it through the client
  assets' reader is the next step.

### Codex round 3 on HA28 (NO, one finding, fixed)

- A repaint read the already-themed token and lost the fallback faces.
  Each root and token now keeps the face list it had before any theme,
  and every repaint puts the winning family ahead of that.

Three rounds done.

### Land held

At 22:3x the coordinator asked every lane to hold lands while ha-engine
cuts v0.1.133 from main's CI run on 38cfd2cdf. These commits wait in
the worktree until the coordinator says the cut is done.

## The coordinator's review, and HA28's leftovers

- The coordinator held HA11 to "plays and looks unchanged": the resident
  filter for rows with levels and no `cull` now covers library rows
  only (`25c859a30`), so no zone without a library draws differently.
- A `map` tab row dresses the menu's own MAP tab: its title, icon and
  place among the tabs. Every play tab now carries its order, so the
  map, registered tabs and action tabs sort as one list.
- A tab row opening a panel the bag doesn't draw is an action tab once
  an owner offers that panel (`offerPanel`): the compendium offers the
  journal's book, and the page offers each declared `panel` row, opened
  as a static data panel. With no owner (a `shop` row, so far: a shop
  needs its trader) the row adds nothing. It still counts as a declared
  row for which optional tabs show, as the format says.
- A tab glyph naming an atlas cell draws again when its atlas arrives
  (`watchIconAtlases`), so a bag that registers before the HUD installs
  the atlas no longer keeps a blank glyph.
- A grid stay's tab rows shape the page's bag while the feet are in the
  cell (`BagMenu.declare`); the page's rows come back when they leave.
- A grid cell whose theme declares fonts hands its HUD the copy's
  assets, as a cell with a hashed atlas already did.

### Codex on the tab rows (NO, five findings, all fixed)

- MAP stays first until a `map` row orders it: a plugin tab with a
  negative order no longer slips ahead of it in a zone with no rows.
- An action tab no longer closes the menu (that resumed play and took
  the pointer before the overlay opened). The owner decides: the book
  closes the menu silently and resumes play itself on its own close; a
  declared panel opens over the menu.
- A grid stay offers its own declared panels for its tab rows, on the
  stay's scope; the latest offer of a name opens it and the page's
  comes back when the stay ends.
- The retained compendium offers the journal too.
- An open bag stays on its tab when an owner's offer reshapes it.

### Codex round 2 on the tab rows (NO, four findings)

Fixed:
- A tab row naming a declared `panel` no longer opens it as a bare data
  panel: a panel that repeats over its owner's data, or names actions,
  would throw with no values or handlers. The row is a tab only once
  the panel's real owner offers it (`offerPanel`), as for the journal.
  No owner offers a declared panel yet, so such a row adds nothing.
  That also drops the Back-key finding, which was about those panels.
- An undressed MAP goes back to the front of the bar.

Left: a grid stay's tab rows choose among the page's own bag tabs, so
PACK and FEATS show the page's inventory and progress (its slot count,
its feats), not the cell's. Before this a cell's rows did nothing at
all in the grid.

### HA14 held items from item rows: not built, and why

The native arms stand from `held/slots.json` (`withSectionArms`). That
document says more than item rows do today: the registration order,
the primary, rifle, secondary and extra destinations, selection
unlocks and the first pick, mounts, refills and upgrades (a bow's
charged pierce, a blade's pass), plus `bindAt` and `pause`. Item rows
give `slots`, `equip` and an `items/held/<class>/` document. Arms built
from rows alone would guess the rest, and their step and save names
hang off the slots id, so a guess could break a save. Format has to
say those fields (or a rule deriving them) first.

### Codex round 3 on the tab rows (NO, two gaps, left)

Both are places the new rows don't reach yet, not changes to a zone
without them, so they wait:
- a compiled-runtime shard's grid stay applies no tab rows (the cell
  HUD's gate is for data cells only);
- a standalone runtime-owned page dresses its tabs but installs no
  declared atlases, so an atlas glyph there stays blank.

Three rounds done on the tab work.

## The cook gap (coordinator's ask): read, scoped, not built

What happens. The box runs one cook worker, at the engine build the
signed staging release names (`cook-follow.mjs` reads staging only;
`release-cook.mjs` moves the cook with staging). Its cooks are keyed by
its own cook hash (`cookHash.ts`, the cook job's import closure). When
staging cuts ahead of production with a different cook closure
(v0.1.132's 002713... against v0.1.131's 7a4492...), every head uploaded
after the move is cooked only at staging's hash. Production reads its
release's hash, so a production pin of such a head waits and is
refused until production moves too.

Why a flag in the worker can't fix it. A v0.1.132 checkout can't make
v0.1.131's cook bytes: the hash names the code that made them. Cooking
at production's hash needs production's checkout.

The shape I'd build (the next session, if the coordinator agrees):
- `cook-follow.mjs` follows both signed releases and writes both builds
  into the root-owned state (`COOK_ENGINE_REF`/`WILDSHARD_BUILD`, plus
  production's pair).
- `rebuild.sh` step 4 installs a second read-only checkout for
  production's build (same user, pnpm store and AppArmor'd `unshare`),
  only when its cook hash differs from staging's.
- `cook-worker.mjs` already runs every job as a child (`cook-job.mjs`
  from `root`), so it keeps a lane per live cook hash: each head is
  cooked at every lane whose channel reads it (production and preview
  heads at production's too, while the hashes differ). One unit, one
  port, one queue.
- Tests: the worker's lane choice (two hashes, one hash) with a fake
  job runner; `vps-rebuild-proof.sh` for the second checkout; and
  `release-cook.mjs` dropping the production lane once production moves.

Not started in code: it touches the box's unit, rebuild and follow
state, and I'm near my context limit. Nalati's cook time (the second
ask) isn't started either.
