# Pine elites 2: the Imperial Bull as a brain (HA18)

Lane pine-elites-2. The last of Pine's four elite laws. His program has
three bindings (main, rival0, rival1), each with its own slots and
draws. The coordinator chose to lend one law to all three:
`SpawnScript.lendBrain` now lends to every binding of the group, and
the frame says which body calls (`script.self`).

The rivals' acts became named views the seam turns back into the
guest's commands: `rise` (x, z, then the caller's own spawn), `release`
(scripted 0), `rally` (the callYaw and call channels), `height` (the
look height alone). The reads 0.116 has no name for ride fields these
brains never answer; `SCRIPT_FRAME` is the one table to rename at
0.118 (`script.*`).

Proof: the rivals play (dusk, lead 3 m off, a blow every second) in
two rooms of the pin, 900 ticks, every binding's slots, staged
commands and every body compared; a guest save and a brain save stood
under the brain. A rival's 55 m nudged by 1e-6 goes red at tick 119,
when the rivals rise. 4 s locally.

## The guest's bank and the product's own brain

An AS twin must draw its guest's numbers. The guest draws DecisionHost's
counter mix, which is the v2 RNG's algorithm 2 (seed words, counter,
binding, instance). So a projection lent a `GuestStream` writes that
continuation in its rng bank instead of a Mulberry32 state, and takes
the module's counter back to the guest at accept. The brain call
carries the binding's stream; the TS references still draw through
read op 12. Proven at the bank's bytes with the template module (it
draws nothing); that its in-module draws equal op 12 is the AS twin's
proof.

`installNativeEliteFeature` now takes the product's own elite brains
(`productEliteBrains`): an elite brain whose entity is the fight and
which names the `strike` view runs that fight's guest. No shard has one
yet (Pine's on build needs an sdk with format 0.116 for `elite`).
