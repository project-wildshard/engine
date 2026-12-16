# HOST-AUDIT (lane stack-polish): J295 splits for ha17-9 and the ruler

ha17-9's two room-test files ran 47 s and 48 s for five local runs, right at
J295's 50 s line. Most of a play's time is saves (about 0.6 s each) and
standing worlds, not ticks. The world play and the saves play each checked
the rows' world against the plan's tick for tick, the same boots and inputs
both times, so that half ran twice. elitesWorld now takes `compare` and
`save`. Each play is split in two: elites-plan-world (tick for tick, the
save at 120), elites-plan-stood (the plan's save stood again and played on),
elites-plan-saves (the rows' save stood under the plan) and
elites-plan-twice (the refusal). Every check still runs, and one run of
each file is 4.4, 6.0, 5.3 and 1.8 s.
