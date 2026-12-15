# The page draws the night's riders without the old law (HA18, nal-fights-2)

The delete (plan/nal-fights-delete) was waiting on a client path that
draws riders without `PatrolLaw`. Reading the page end to end: on the
wire the page never steps the law. The server rides the night (old
law, or the encounter brain with Nalati `timed` on), and the page
draws its rows (`showRows`), hears its shots and tears and flies the
arrows (`flyRows`). Still, `PatrolEncounterView` made a `PatrolLaw` in
its constructor and attached the roster to it.

Now the view makes its law at first use (`law` is a getter). Only a
local caller makes it: a tape world, `update`, `spawnRider`,
`spawnLine`, `dissolve` or `dawn`. A roster attached earlier is handed
to it then. `attachActors` still loads the rider's model at once, as
the law's attach did. `riders` and `killsTonight` read empty and zero
until a law exists, which is what the page saw before (nothing ever
spawned through it on the wire).

Proof: patrol-encounter-view.test.ts, the new HA18 test. A page
attaches its roster, draws a row-driven rider, flies a heard arrow,
says a tear and casts a ray, and holds no `PatrolLaw`. The first
`spawnLine` makes one on the roster attached before. It failed first
(one law made at construction).

Also: `timedWorld` takes product folders (`old`, `brain`), and
encounter-brain-timed-product.test.ts runs the room's night with an
off build against an on build (`WS_NALATI_TIMED_OFF`,
`WS_NALATI_TIMED_ON`). It is skipped where they are not named.

Run on Nalati plan/nal-fights-2's builds (`timed` off against on,
the patrol folded into weather at batch 8): the room's night is
tick-equal, with two kills, a save mid-line and the dawn, and the on
world holds the brain (the helper now asserts which world runs what).
Nalati's harnesses against this engine: port 2,940, ride 13,736
(restore at breaking 250), and the argymaq elite 41,500 (restore at
breaking 250). All are identical every tick.

Fix: 060c77e16's comment in encounterBrain.ts named the zone, so
zone-words went red. It now names the mechanic. f114 fast-forwarded
plan/f114 to 060c77e16, so it needs this commit too.
