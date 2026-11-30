# Pine's near trees, refused whole by the cell clip (QA 11-29 row 7)

> Written by: Claude

Jake, 11-29 ~20:30 Cancún: "Pinewood / pinehollow is broken, none of the
trees render on desktop". Staging (v0.1.103) and a local main build
agreed: Pine's forest is one model drawn as four batches (bark, needles,
twigs, the far card). The culler chose 284 near trees and 526 far cards,
but the three near batches had `visible = false` on the mesh itself, so
only the far cards drew, from about 80 m out. A trap on `visible` named
the writer: `cellClip`'s check, in the draw guard.

The grid clips every draw in a cell at the cell's edge. A draw that
casts shadows and crosses the edge is refused whole, because clipping
only its colour program would still upload its out-of-cell triangles
into the shadow maps. For a batch, `batchedBounds` decides copy by copy,
but over every active copy, chosen or not. Pine places trees out to 245
m of the 250 m half; 11 to 20 of its 918 copies (bark, needles, twigs)
cross by up to 8 m, so all three near batches were refused at every
position in the cell, including its centre. The far card casts nothing,
so it was clipped and drew. The phone tier in headless WebKit is batched
too and showed the same refusal (33 near trees chosen, none drawn); its
far band starts nearer, so it looked thinner rather than empty.

The fix keeps a batched caster drawn: its colour program is clipped like
any crossing draw, and the copies that cross leave its shadow pass:
`leaveCopiesOutOfShadows` marks them on the `ChangedBatchedMesh` (the
engine batch every placed model draws through), whose shadow step hides
them and shows them again, as PF13's CastSplitBatchedMesh leaves its
uncast group out. A first cut wrapped `onBeforeShadow` per mesh and the
`no-hook-chain` lint refused it, and a new class member broke its
`customSort` type against BatchedMesh's, so it is a free function. A
plain mesh, an instanced caster or a three BatchedMesh is still refused
whole.

Guards: `test/grid-cell-containment.test.ts` (a batched caster with one
copy over the edge stays drawn, clipped, that copy out of its shadows)
fails without the fix. The ship proof
(`src/scripts/ship-zone-entry.mjs`) now fails a tier when a batch is
hidden whole while its culler draws copies; on staging today it fails
Pine on both tiers.

Not found: which commit made it visible. `cellClip`'s refusal and the
copy-by-copy batch walk date from 11-07 and 11-15; older builds no
longer build (their pins refuse mirror-salt, or predate the lean
layout), so no bisect ran.
