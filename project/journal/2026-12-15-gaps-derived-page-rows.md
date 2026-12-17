# Gaps: the engine's own type for derived page rows

Lane gaps, on plan/dw-quests-2-delete (dc7a34471). dw-quests-2 found the
format quest-kinds delete (53e8717f) and the engine deletes (2bbddb185,
dc7a34471) do not typecheck together: `withTablePages` still builds
`quest.composition` and `quest.spawns` rows, typed as the plan's rows,
and the plan no longer has those kinds.

The rows are the engine's now, so the engine types them:
`src/shared/game/shardfile/engineFeatureRow.ts` has `DerivedPageRow`
and `EngineFeatureRow` (the plan's rows less the two kinds, plus the
derived ones). `withTablePages` refuses a plan that names either kind
(the check moved in from `admitClientPlan`, same message), and the
installers and the registry take `EngineFeatureRow`. Tests that read an
older product's `server/quest` go through `legacyServerQuest`.

Typecheck is green with the branch's 0.116.0 patch (fb0ded2a) and with
a patch made the same way at 53e8717f. The Captain test fails as on the
base: the delete refuses r26's `server/quest`, until Driftwood uploads.
