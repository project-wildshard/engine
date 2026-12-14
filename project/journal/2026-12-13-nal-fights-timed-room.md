# The patrol's AS law in a room, and why the product cannot carry it yet (HA18, lane nal-fights)

The lead decided to give the patrol law a module of its own, the
Titan's way, in place of the weather fold (290 fields and 314
channels, past a projection's 256). That decision meets a second cap,
so the on-build is not done.

## The second cap

The pinned Nalati product's `actors/return-scripts` already holds 8
modules: course, admission, held-weapons, titan, mounts, kokpar,
weather and pasture. Format 0.114's return modules allow "at most
eight return modules" (scriptContract.ts), and 0.115 keeps that rule.
Sim instances are capped at 9 (SCRIPT_LIMITS.instances), and Nalati
already uses all 9: its one spawn script plus those 8 modules. A ninth
module is refused twice: the format refuses the section, and the
engine refuses the loan (`ReturnProgram.lendModules` parses with the
same schema). `productTimedBrain` reads the brain's module from that
section, so the product cannot name it.

Ways out, for the lead or Jake:

1. Raise both caps in format 0.115 (the format is unreleased on
   plan/nal-fights), and the engine's lend with them.
2. Free a slot: fold two of Nalati's other modules into one. The
   kokpar build compiles both kokpar's module and the course; it is
   the likeliest pair, if their joined frame fits.
3. Shrink the patrol brain to fit the weather fold. That changes its
   memory columns, which the host reads.

## What is proven instead: the AS law in a room

test/encounter-brain-timed-world-as.test.ts loads the pinned product,
runs the old host, and lends the AS law (compiled over the product's
own patrol rows) to the second world. The law's module goes to a
child scope, because the host scope's loan holds the product's asset
map. The two worlds run tick for tick over 4,200 ticks: 3 riders at
most, 0 shots, 2 kills, then the dawn. The brain's world was saved at
tick 601 and stood again, and played on alike. The engine's
instance limit (9) let the test lend that module beside the product's
8. A product can still declare only 8.

The room scenario moved to test/helpers/timedWorld.ts. The
reference's room test now uses it, and its run is unchanged: 1 test,
green.

Its frozen guest is the line-for-line test's: the product's patrol
rows compile to the same request, so the test runs in CI from the pin.
