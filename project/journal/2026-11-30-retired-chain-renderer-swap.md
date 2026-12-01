> Written by: Claude
> State: building, 2026-11-30 (meta QA 11-30 row 7, lane opus-engine-bugs).

Phone WebKit's loopback tour held at Nalati's arrival from Driftwood: "Compressed texture Image_0 has no mipmaps and is
not resident on this renderer". A diagnostic build read the texture at the throw: retired by a draw (its CPU chain gone),
its sampler and versions unchanged, and no native row at all on the renderer asking, texture or source, while an older
renderer's retirement record still named its storage. A same-page zone entry (ZE10a2) disposes the session's renderer
and builds the next zone on a new one over the kept context; a page cache kept the texture through that swap, so the
new renderer was handed a texture whose only pixels were in a renderer that no longer exists.

The fix: a renderer's disposal disposes every texture it retired, before three forgets its tables. The GL texture is
deleted on the kept context, and every cache that keeps a texture until it is disposed forgets it, so the next zone
transcodes it again. An upload that still meets such a texture says so: the chain was retired on another renderer and
the cache that kept it outlived that renderer.

The first tour on that fix held the same way, now naming the cause ("retired by a draw on another renderer, and the
cache that kept it outlived that renderer"). Stacks from a second diagnostic build: the texture was registered by a
glTF parse, and the next zone's precompile uploaded it. The memo that kept it watched nothing: `cacheUntilDisposed`
walks a container's resources but stopped at scene nodes, so a memo of `{ scene, animations }` (a parsed rig, as the
viewmodel arms keep) never heard its textures disposed. Its watch now walks into the scenes a container holds.

The tour still held on that, and a labelled diagnostic named the texture: Nalati's sheep crowd rig atlas
(`sheep.phone.rigged.glb`, disposed by the old renderer's retirement, as it should be). `crowdRig`'s page map
forgot a rig only when its load failed; Driftwood's session had loaded Nalati's sheep as a neighbour, so the arrival
reused that rig. It now forgets a rig once any of its resources retires (`cacheUntilDisposed`), with its own test.
