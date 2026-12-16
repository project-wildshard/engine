# HA15 delete: no roster file lookup (lane ha15, not applied)

Written by: Claude (agent), lane ha15.

`withSectionPopulation` looked for Pine's `actors/roster.json` by name (SILLY-LIST S9). Under camps the file gave only
its `hunt.bands`, and `creatures.schedule` (format 0.102, `installBodySchedule`) stands those; Pine's `creatures` switch
(shard-pine-hollow `plan/ha15`) writes the schedule and drops the file, tick-equal on its w3-ports proof. So the
lookup goes: declared camps gate the family (environment, elites, spawn scripts, elites ready). A kept plan that names
`population.roster` still runs as written.

Apply after Pine uploads with `creatures` on and its pin moves. Then update the tests that read the pin's roster file:
`test/camp-port-elites.test.ts` (the roster and schedule tests read `actors/roster.json`) and
`test/fixtures/engine-lift/pins.ts:54`. Game typecheck and `lint:game` pass; the pin tests were not run here (this
worktree has no pins installed).
