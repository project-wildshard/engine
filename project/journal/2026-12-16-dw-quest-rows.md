# dw-quest-rows: a page's entry stands its last three rows

Lane dw-quest-rows (HOST-AUDIT HA19). `withTablePages` already stood a
page's composition and spawns from its table row's `entry` (D20).
Driftwood still wrote three more plan rows beside it:
`quest.continuation` and `quest.world` (both name the page) and
`quest.reference` (the places reference the composition publishes to).

Format c1e1d7be adds `continuation: true`, `world` (`ambient` optional)
and `referenceOwner: true` to the entry. Here each stands the very row
the plan held: `{ kind: 'quest.continuation', table }`, `{ kind:
'quest.world', table, ...world }`, `{ kind: 'quest.reference', id:
entry.reference }`. They stay out of the composition row. A plan that
also names one of the three refuses, as for the composition. The entry
type is the engine's own, so this works on the 0.119.1 pin.

The rows go after the composition, so the installers see the plan they
saw before (each kind has its own phase and rank).
