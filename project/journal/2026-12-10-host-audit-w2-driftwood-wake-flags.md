# HOST-AUDIT HA18: a fight wakes on its own flag, tick for tick (lane w2-driftwood, third session)

The last session moved a chapter wake into the boss's decision row (a `scripted` fight, the begin verb). It played,
but 2 to 7 ticks late: a row calls at 10 Hz and its commands land on the next step. "Plays unchanged" means equal, so
the wake is now data on the encounter row (format `flags`, plan/w2-format-driftwood-2): `wake` keeps the fight dormant
until the flag holds and arms it inside the encounter's own step; `won` is raised on the `boss.attempt` win and cleared
once the body stands again, exactly what `bindDeclaredWake` did. The chapter's wake cue ran in the same step before the
encounter's, so arming at the top of the encounter step lands on the very tick the cue did.

A fight that declares `flags` switches the chapter wake's half off (`declaredWakeFight(...).own`): no summon, no
`summoned` wait, no death flag; its cues stay the page's. The wake row file itself goes with HA19's page work.

The scripted-row piece (85ab0c74e) stays: a scripted fight's row can still begin it, and it is generic.

Proof, Driftwood (linked scratch, sdk main, format w2-format-all plus flags, this branch): the shrine journey recorded
on the old build (20,597 ticks, the altar pressed at 19,064) played on old and new: every body and the player equal
every tick at full precision, all 83 events (blows, deaths, flag sets) equal, through the Captain's death (20,476) and
`dead:captain` (20,477). With the flag check disabled he never stands: the flag is what wakes him.

Codex round 1 on the format: each flag is taken over apart (`OwnWakeFlags`): a fight naming only `wake` leaves the
chapter's death flag to the chapter, one naming only `won` leaves its summon. A scripted fight that waits on its wake
flag ignores its row's begin until the flag holds. The Driftwood tape stays equal every tick.

Codex round 2: a quest page's summons now waits on the wake flag too; a fight that wakes on the very death flag only
its own chapter-filed win raises is refused by name; a native fight's boss row that names `flags` is refused (it reads
none) rather than dropped. `OwnWakeFlags` carries the flag names. Tape still equal every tick.

Codex round 3 (the last): a wake row that still files its own death flag is refused when that flag is another fight's
`flags.won` (two writers of one flag). Tape still equal.
