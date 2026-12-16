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

## Pine's own module, step for step

Pine's life module already declares 256 of 256 channels with the King's
law folded in, so the format keys a decision's actions by signal, then
channel (format 93bfdc2f), and Pine's chain answers both its steps on
life's `accept`. The host now reads that shape.

`test/quest-step-decision-module.test.ts` is the real proof (fixtures
`test/fixtures/quest-wasm/zone-steps.json` and `zone-life.wasm`; the zone-words lint keeps
zone names out of engine paths): Pine's rows, its
decision and the life module as it ships with `boss` and `questWasm` on
(written by Pine's test/quest-wasm.test.ts), runner against host over
192 finished steps (six signals, sixteen flag states, with and without
a pack). All equal; 36 fire. Dropping one observation from the decision
turns it red. Five runs take 30 s on a loaded machine.
