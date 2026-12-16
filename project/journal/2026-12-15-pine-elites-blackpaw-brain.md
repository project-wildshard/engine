# Pine's elites as brains: Blackpaw first (lane pine-elites)

Pine Hollow's four elites were never native kernels like Nalati's: each is an
admitted AS guest (`behaviour/elites/*.as`) that SpawnScript runs through a
DecisionHost, with EliteCore around it. So the brain goes where the guest
went. DecisionHost takes a lent `DecisionBrain` per binding and calls it
exactly as it calls the guest: the same cadence, the same queued events (the
tick is one of them), the same `dt`, the guest's own reads, the same command
checks and the same staging. `game/elites/scriptEliteBrain.ts` turns the
brain's verbs back into the guest's commands (`steer`, `place`, `hidden`,
`look`, `cancel`, and the `strike` view and one view per cue).

The nice part: the brain's memory is the guest's state slots by name. A save
keeps its shape, and an old save is the brain's memory as it stands, so the
migration is the identity, and the room test proves it.

The trap: AS rounds `Math.atan2` with musl, the sim's portable atan2 is one
bit off. The TS reference uses a port of AS's own atan2
(`test/helpers/asMath.ts`). The AS twin gets it free.

Blackpaw's TS reference plays his guest tick for tick in a room of the pin
(slots, staged commands, his body, the lead, the blows), with the guest's
save and the brain's both stood under the brain. A burst a nanometre off goes
red. The file runs in about 5 s.
