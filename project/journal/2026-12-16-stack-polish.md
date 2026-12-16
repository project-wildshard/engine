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

The ruler (`host-ruler-server-roots`, "every imported binding is reached")
was red on the deletes' stack from ha17-5's delete on: a deleted host's case
was the only reader of what the plan's own step (`prepareDeclared*`) now
stands, so the environment's, the hunt's and now the elites' bindings were
reached by nothing. integrate-3 (2cb8cc7d2) fixed main's two by moving the
laws into nativeAssembly.ts, which runs the steps always. The general fix is
in the ruler: what nativeAssembly.ts imports from nativeAssemblyHosts.ts,
besides the dispatcher, is read like a case, and what it reaches roots with
it, shared or under its NATIVE_GATED id. A fake hosts file and nativeAssembly
pair proves it (red before: `b` and `c` unattributed).
