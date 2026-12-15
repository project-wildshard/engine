# The timed world splits for the file budget (lane f114)

Written by: Claude (agent), lane f114 (HOST-AUDIT).

nal-fights' two timed-world files ran 66 and 69 s on main CI, over J295's 60 s a file. `-as` was at an amber streak
of 3, the point at which amber turns main red, with train v0.1.149 next. Each file stood three worlds at once: the
old law, the brain, and the brain's world saved mid-line and stood again.

`timedWorld` (test/helpers/timedWorld.ts) now takes a `part`. `unbroken` runs the old law against the brain, with no
save. `saved` runs the brain against its saved and restored world, with no old law. `all`, the default, runs the three
worlds as before, which is what the product test still uses. Each of the two files is now two:

- `encounter-brain-timed-world.test.ts` (unbroken) and `-saved.test.ts`, with the lent JS law;
- `encounter-brain-timed-world-as.test.ts` (unbroken) and `-as-saved.test.ts`, with the AS law.

Each part still checks every tick: the old law against the brain, or the restored world against the brain. The four
files took 31 s together on the MacBook with two workers.
