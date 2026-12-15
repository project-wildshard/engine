# quest-wasm: the step host asks the zone's program

HA19 wants the quest hosts off the engine. The step logic is the
smallest real piece: a finished talk, follow or kill runs the step rows
whose conditions hold. Until now `QuestStepRunner` evaluated the rows'
`when` and `once` itself, in TypeScript, for every zone.

`QuestStepDecision` is the generic half. The step rules row may now carry
the zone's decision (format cc7a6080): which program signal each step's
kind and target asks, which flags the program reads, and each channel's
actions. The host asks, then commits the channels' actions in the row's
order. It names no zone word and owns no condition. The composition picks
it when the row has a decision, and the runner otherwise, so every
current build plays as before.

The proof is the runner against the host on a chain shaped like Pine's
(the paid talk, the follow), over every flag subset, with and without a
pack, for six signals including ones no row names. They match, and so
do the refusals. The real Pine program joins the proof in Pine's own
test, which compiles the folded module.

The format patch is now v0.116.0..cc7a6080.
