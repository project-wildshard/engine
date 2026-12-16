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

## Ironhide

Ironhide draws (his wander, his second charge). The host's own read op 12
is the guest's stream: the same mix over seed, binding, instance and the
counter, advancing `nextRng` as the guest's draws do. So the brain draws
through the guest's read, in program order, and the count stages as the
guest's did. His strike clock, seed and last hit ride the frame's hit point
(nothing else uses it on these calls); 0.118 can name them. His fight and
his wander play his guest tick for tick, saves too.

## The Ghost Stag

The ghost reads the most: the target's yaw, the ground twice per try as he
comes back around the lead, draws inside that loop, and his last hit. All
of it is the guest's reads, so the brain gets it for free; the target's yaw
rides `headY`. AS `Math.sin` and `cos` matched V8's here, unlike atan2. The
play chases him (the lead stands 8 m off every half second), so he flees,
fades, comes back and fades again, saves too.
