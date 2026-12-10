# On-demand releases have no hours

> Written by: Claude (green-light), 2026-12-10.

HOST-AUDIT wanted engine cuts around the clock (HD43), and the only way
past release-now's 08:00 to 22:00 Cancún check was a per-release waiver,
ALLOW_OUTSIDE_RELEASE_HOURS with Jake's words, typed again each night.
The first build of this lane was a checked-in list of plan-scoped green
lights. Jake cut it shorter the same hour: "Ok the timer is off and it's
on demand so we can nuke the 10pm to 8am quiet period for on demand, and
keep it for timers" (meta LEAN-RELEASE D12, over grill Q14 "Keep it").

The window existed to stop the old release timer from shipping while
nobody was awake. The timer has been off since LEAN-RELEASE D1, and a
lane that runs release-now is someone deciding to ship, so the window
only got in the way. decide() now checks the hours only for a
`timer: true` run; release-now never passes it, and nothing in engine
schedules a release. The window stays as `inReleaseHours` for whatever
timer comes back.

The waiver env is gone from decide(). stepEnv still drops
ALLOW_OUTSIDE_RELEASE_HOURS, because a shell that still exports it out
of habit would trip the push hook's J381 check at the tag, as v0.1.129
did. Lock, one hour between cuts, green full CI and nothing new all
stay. Guard: test/release-now.test.ts (03:00 Cancún on demand starts,
a timer at 03:00 refuses).
