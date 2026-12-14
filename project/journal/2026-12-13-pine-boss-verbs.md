# The brain learns a ground fight's verbs (lane pine-boss)

Pine's Antler King is the last fight on `boss.ground`. His law moves
into a Pine module like the Golden King's and the Titan's, but his fight
stands on open ground and his choices stay his own decision row, so the
brain host learns format 0.115's pieces (a local pnpm patch until that
release): the presence step (the brain arms its own encounter, reading
the state and the night, and hears its seal), `who` (an add as the body
verbs' body), `touch` (a strike row's contact from a body, with a lane's
ends, a ring's radius or a point, its landing written to memory, or a
bare blow), `player` (the soft wall's shove and clamp), `decide` (the
body's decision row, its continuation in the fight's), a view with as
many `more`s as it needs, a focus point for the head fields. Rounds go
from 8 to 16: a ground law's step says more than one call can carry.

On plan/pine-boss only: it lands with the format release.

## WIP: the ground installer and the reference law (untested)

`src/server/game/boss/groundBrain.ts` is the world's half for a ground
brain (declared bodies, the decision row bound and driven, touch and
blow, shove and clamp, the orb, the record, the struck view, the
dormant step). `test/helpers/groundLawBrain.ts` is the roaming law
written as a brain program (memory only, two Mulberry32 streams, the
step cut into six `again` rounds), the twin Pine's AS module would
copy. Both typecheck; neither is wired or compared yet. The next lane
writes the compare (old law vs this, fake ports, to the win and a
mid-fight save) before trusting a line of it.

## pine-boss-2: the compare passes, tick for tick (lane pine-boss-2)

The compare runs on Pine's built product, not fakes: the old ground
host (`installGroundBoss`) against the ground brain (`installGroundBrain`
over `groundLawReference`), lent through a seam in the `boss.ground`
case (`lendGroundBrain`; a product whose King's encounter row carries a
`brain` takes the same path with its own module). One pilot stands the
player in the clearing at night, walks a ring, stands still by the
centre, stands on a lantern, goes to the soft wall, strikes ribs and
hide by turns, and walks out after the win. Every tick's line is the
encounter, every fight view said, the King's and thralls' bodies and
the player. Equal to the win and out, and equal after a save in phase
II and in phase III. The old host's own restore says its room again
(its view latches were never saved); the brain's latches are memory.

What the compare found: a summon's second thrall took the first one's
lane (the frame does not know an add stood this call); the soft wall's
clamp moved the player after the law had read them; a thrall's leaving
view wants its own height (`add.h.y`, a frame field for presence brains
only, so the Titan's frame stands); a retired body must leave a
presence brain's encounter; the memory's `present` hid the frame's
(renamed `here`); the installer declares the roaming standing looks.

## pine-boss-2: the King's law in AssemblyScript

`kingLaw.as` is the law Pine will ship: the reference program written out in
AssemblyScript, with every number in a generated `kingLawRows.as` so the
hand-written half holds none. It passed the old fight line for line on its
first full run, saved in phase II and III too, and a faster lane in the rows
turns the compare red, so the module is what runs. Two traps on the way: AS
reads `4|8` as an i64 where an f64 argument is wanted, and a scope lends one
asset map, so the module's bytes join the world's map instead of their own.

The harness now takes any built Pine product, so the brief's Pine
off-vs-on compare runs here: the off build's King on the old host, the
on build's on his own encounter row's brain and module. Pine's build
was also the first to parse his brain row through the schema, and the
memory bound (1e6) refused his stream states; the format branch lifts a
slot's initial to any 32-bit state, and the patch here follows it.

## pine-boss-2: the King shares Pine's life module

Pine's boss-on build was refused: ten sim modules, and a level runs
nine (`SCRIPT_LIMITS.instances`, a real budget, as king-full-5 found for
Nalati). So the King's law folds into Pine's life module by `shares`.
The joined frame was over 256 fields and channels, so two cuts, both
proven by the compares: a brain says its add `slots` (format 0.115;
the King's are his law's three), and the King's verbs go 24 to 20 (18
at most in the compares). The AS law's pins are refrozen.
## pine-boss-2: the `boss.ground` delete, written ahead (not applied)

On `plan/pine-boss-delete`, for Rule 11 after Pine's boss-on upload and
pin. It removes `installGroundBoss`, the roaming fight
(`roaming.ts`, `phasedBossRoaming.ts`, `continuation.ts`) and the roaming
pattern of `bossPhase.ts`; `boss.ground` then throws by name when the
King's encounter row has no brain. The observation the proofs read
(`nativeGroundBossObservation`) stays, now read off the brain's memory,
and a lent brain wins over the product's, so the reference still plays
the product's module. Census on 2026-12-13: 31 served heads, and only
Pine r35 (`sections/server/boss.json`) carries `boss.ground`; Driftwood
r26, on every stage, carries none.
