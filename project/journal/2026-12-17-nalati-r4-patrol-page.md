# The night and the elites stand from the patrol's page (lane nalati-r4)

Nalati is the last zone writing `timed.encounters`, `elite.construct` and
`elite.entry`. Format 0.122.2 lets a patrol stand carry a `page` with the
timed row's fields and an `elites` piece with the two elite rows'. The
engine now stands the three rows from it, as enc-home stood
`arena-room.entry` from a room fight's page: `standPageRows` yields them,
`withStandPages` refuses a plan naming a kind a stand stands, and the
slots read their sites from the page's night. The three installers take
the engine's own row types (no re-parse through the plan schema), so the
kinds' format delete leaves them standing.

Proof on the pinned Nalati r31, moved in memory (helpers/patrolPageMoved):
the admitted rows equal the plan's less `species` and `fight`; the slots
prepare with no plan row; 30 ticks beside the plan world, and a save each
way at tick 15, play alike. `vitest related` over the changed files, on main 601445cf3: 421
files green.

## Nalati r33 pinned (12-18)

Nalati 0.0.32 r33 ships `pages` on: its plan names none of the three
kinds; the night patrol's page carries them. With it pinned, the tests
that moved r31's plan rows onto the page in memory have nothing to move:
the moved-world test and its helper go (Nalati's own compares proved
r31 against the page build tick for tick: port 3,180, ride 13,736,
argymaq 41,500, saves both ways). The patrol-page test now reads the
pinned page directly, the wind-rows test takes its rows from the page's
elites, and the live-plains fixture reads the elite constructs there.
The host ruler's `standClientFeatures` mirrors the patrol page as
admitClientPlan stands it, and `--feed` re-measures the register: three
single-shard page features (the three kinds, now page-stood) drop out.

## The storm figure's literal (12-18)

Format's one-way ceiling `engine.kind-literals` is 0: no engine source
literal may spell a pinned species kind. `TimedEntryRow`'s figures typed
`storm: 'rider' | 'captain'`, and `captain` is a species kind, so the
next format CI would have gone red on engine main. The figures now take
the format's own type (`EncounterStandPatrolPage['figures']`).
