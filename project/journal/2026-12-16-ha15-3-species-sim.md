# HA15: encounter species from the species rows (lane ha15-3)

`readEncounterIntake` fed the patrol, the arena room, the slots and the
wind elite from Nalati's own species book, `actors/sheep.json`. The
species rows already carried kind, variants and body; format 0.119 adds
`sim`, the species program row the hunt runs on. So a kind whose row
carries `sim` is read from the row, its recipe's dims the row's, and the
book is opened only for a kind without one. On the pinned Nalati the row
dims equal every variant's packed skeleton dims, so the intake is equal
kind by kind (test/species-sim-rows.test.ts). The format patch carries the
row (441e77f6); the store was not touched: the worktree linked a scratch
copy of the patched package.
