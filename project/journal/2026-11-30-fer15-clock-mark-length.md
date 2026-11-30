# FER15: clock marks long enough to sample

Nightly 46504160501 failed heads job 4 on sunscar-dunes: boot threw
"Stall profile has no clock mark sample (0 mark-stack nodes; 6309
samples)" while play's profile was being finished, and the closed page
then failed the draw phase. Sunscar passed every phase on 43de77d19
and b458795d0.

The mark is a named busy loop the profile anchors its clock on. It ran
30 ms, six 5 ms ticks on paper. Ring 2's Nine profile lost both marks
the same way on 11-22 (2,184 samples), and the backup mark added then
did not help here: a loaded hosted runner drops whole stretches of
ticks. Neither mark appeared in the profile at all.

Each mark now runs 250 ms (`CLOCK_MARK_MS`). It runs after the window
it anchors has ended: the play window ends as the first mark starts,
and the boot's stages end at control. So the length moves no
measurement and no threshold. A profile with neither mark still
refuses.

Guard: test/load-stalls.test.ts, "FER15: a clock mark keeps the page
busy long enough…".
