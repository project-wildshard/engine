# The patrol's and the wind elite's old laws go (12-18, final-sweep)

Lane final-sweep-laws, under Jake's "can we get all of this done".
Nalati r4 left one line: the native kernels' old laws (PatrolLaw,
DiverBrain's wind pattern) still ran as fallbacks. They are gone now.

Why it's safe: the parent's Rule 11 census scanned 35 heads (the 27 grid
heads, proof-stranger r3 in both migrated forms, script-demo r5 and the
drift originals). Only Nalati r33 has a patrol stand or a wind elite,
and r33 carries both brains (the bodiless roster brain on the night's
rows, and `wind: true` on qyran). So `productTimedBrain` and
`productWindBrain` always win. No served head reaches either fallback.

What changed:

- `patrolNative` refuses a patrol with no brain by name (`Patrol <step>
  has no brain`). Its old-law branch, ordered effects, `aim` and the
  old law's save schema are gone. The old save was never restorable
  under the brain anyway: the patrol had no migration, so nothing that
  works today stops working.
- `windEliteNative` refuses a wind row with no brain by name. The
  DiverBrain host, the `knock` parameter it alone read and `WindKnock`
  are gone. The version-1 save conversion (`fromOldLaw`) stays: it only
  reads the old columns as data, and it's what let r31 saves stand on
  r33.
- `shared/game/boss/patrolLaw.ts` is deleted. DiverBrain loses its wind
  profile, observation, states, members and save. The class itself
  stays, because orbit-diver (Mossgate, Mirror Salt, proof-stranger),
  patrol-diver and burst-flyer still fly on it. `readWindDiverSpec` and
  `WindDiverSpec` stay too: the brain host reads the spec's fields and
  the stoop's damage, the page's entry admits its rows, and the
  isolated-declarations test types against it.
- The page: `PatrolEncounterView` has no law. It draws the server's
  rows, arrows and tears, as it already did on the wire.
  `spawnRider`, `spawnLine` and `dissolve` refuse by name. They stay
  only because the page's elite-output sinks and the arena's rider
  owner still name them, and on the wire neither ever calls them.
  `target` keeps the body's own hit, `killsTonight` is 0, and the dead
  `update`/`dawn`/`shoot`/hit list are gone. `NativeEliteController`'s
  wind branch has no policy: it draws the beam and chevron it hears, and
  `spawn` refuses.

Tests: patrol-law, encounter-brain-timed-law (TS reference against
PatrolLaw) and encounter-brain-timed-product (an off build on the old
law) are deleted. The CI12 patrol checkpoint test in ci12-ghost-owners
is deleted too. I kept the brain-only coverage that still means
something. timedLawSides now plays the TS reference against the law
under test, so encounter-brain-timed-law-as holds the AS law (and its
102-room fold) to the reference, saved mid-patrol and broken red. The
room-world tests already ran the product's own brain against a lent
one, so they only lose the `folders` off-build option. Their saved
files are now the patrol brain's save/restore proof.
patrol-encounter-view tests the wire page: looks, figures, the quiet
look, the gallop, heard arrows and tears, and the refusals.

Size (code, tests and registers): 27 files, 191 insertions, 1,002
deletions; four files deleted.

The host register's two encounterView bindings (`PatrolHit`, `Rider`)
move to `dropped`, so the host-bar count still adds up.

Proof: typecheck, lint and format green. 65 files run (`--maxWorkers=2`):
every test that names a touched module, the timed and wind room
worlds, the encounter stands, the CI12 and Nalati plains verbs. 62
pass, 2 skip (they need named builds), and host-ruler-inventory went
green once the register was fixed.
