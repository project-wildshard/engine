# Nalati r4: the three kinds' engine delete (12-18)

Lane nalati-r4. Format 0.123.0 deletes `timed.encounters`,
`elite.construct` and `elite.entry`; this is the engine half, ready on
`plan/nalati-r4-del2` for the train that pins it.

The night patrol stand's page already stands the three rows (HOST-AUDIT
HA18; engine d4ce8d6e7) and Nalati r33, pinned at f548694246, is their
last writer gone. So:

- `slotsNative` reads the slots' row from the stands alone
  (`standPageRows`), no plan parse.
- `windEliteNative` reads its wind from game/elites only; the plan
  schemas for the construct and the rock go.
- `slots` and `windElite` leave the installer table, the installed
  sides and the native assembly's registrations.
- client-timed-encounters loses its plan-parse case: the format refuses
  the kind outright.

Against the format delete (linked): typecheck green; `vitest related`
over the five files and the test, 432 files, 1,821 tests green.

Left: the native kernels' old laws (DiverBrain, PatrolLaw) still run;
deleting them is their own row.

## On format 0.123.0 (12-18)

Engine v0.1.156 pinned Nalati r33 and went to production, so format
0.123.0 (the delete) was cut and this pins it in the same commit: the
installers' plan reads cannot compile against a format without the
kinds, and the kinds cannot leave the format while a pinned zone writes
them. The cook golden does not move (the chain gains no step). Related
tests: 513 files green; the WebKit trace replay timed out under load and
passed alone.

The format package is a cook input, so the cook hash moved; the golden
digest did not, and cook-version.json records a same-output declaration
(cook 1.44.0 stays) so cook prefill carries the indexes.
