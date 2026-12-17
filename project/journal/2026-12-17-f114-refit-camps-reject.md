# 2026-12-17: a camps refusal rejects again

Lane f114-refit, for f114.

090afc66b (HA15, no roster file) took the last await out of
`withSectionPopulation`. It kept the Promise type, but made the body
`Promise.resolve(sectionPopulation(...))`, so the camps refusal threw
synchronously instead of rejecting.

camp-port-elites awaits `.rejects` on that refusal, and so does any
caller written against the async contract. That test has failed on
this branch since 090afc66b. It passes on origin/main 19993000f. Pine
r41's refusal under 0.121.0 had hidden it, until format 321b2dc2
admitted Pine again.

The executor now runs `sectionPopulation` inside `new Promise`, so a
refusal rejects as it did before HA15. The line count is unchanged,
so the deletes series still applies over it.
