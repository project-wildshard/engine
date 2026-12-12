# The brain host moves into the engine (HA18 step 4, king-full-3)

Step 4 has `PhaseEncounter` (engine) run an encounter's brain. The
brain host sat in `src/server/game/boss/` and took its port types from
the King's `bossPhase.ts`, so the engine could not call it: layers only
import down.

`encounterBrain.ts` now lives in `src/server/engine/ai/` with its own
generic types (`EncounterBody`, `EncounterBodyBrain`, `EncounterPorts`,
`EncounterViews`), exported as `@wildshard/engine/ai/encounterBrain`.
`bossPhase.ts` keeps its names as aliases of them, so every game-side
host and the old law type exactly as before; the delete patch drops the
aliases with the law.

What step 4 has to match, read off the King's live host
(`installArenaRoom` -> `installBossRow`), which differs from
`PhaseEncounter` in more than the script: its own `damage.modify` (only
the shield refuses; no grace, guard or phase clamp, the brain's `clamp`
entry does that), `party.observe(boss, dt)`, the camera focus, the
bounty, `death.checkpoint`, and a publish row with skip and reward. The
order inside a step is boss update, then floor publish, then the think
(every 0.1 s) and the act. A brain-run encounter must keep all of that
or the compare drifts.
