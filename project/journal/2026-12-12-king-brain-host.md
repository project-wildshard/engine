# The King's law as an in-step brain (HA18, lane king-full-2)

Jake wants the King's whole board in Nalati's own WASM. Format 0.113
gives a `combat/encounters` row a `brain`: an `actors/return-scripts`
program the encounter calls inside the fixed step. This is the engine
half: `encounterBrain.ts` runs one over the same ports the old
fixed-arena law is lent, so a host that ran `fixedPhasedBossFight`
runs a brain by swapping one call.

The proof is the compare (`encounter-brain-king-law.test.ts`): the
old law and a brain running the same law (`test/helpers/
phasedLawBrain.ts`, the law re-expressed on the frame) play one pilot
side by side, and every port call, body state and the shared stream's
state match per step, through intro, all three phases, adds, rings,
pour, sweep, a checkpoint resume, the victory, and a save and restore
mid-fight. The fake host's spawns draw the stream too, the worst case
for draw order.

What reading the law against the host settled:

- A view is called with exactly the numbers the law gave it (the
  native binding publishes its argument list), so the `view` verb
  names its count and a `more` verb carries the numbers past three.
- The beam's burn on the King is the brain's `wound`, not a host rule:
  the law guards it with its own invulnerability, which a reset clears
  and the host's flag would not.
- Entries longer than one call (the reset writes ~40 verbs) split with
  `again` where the law has no draw: the host spawn, then the body,
  then the draws and clears, then the drifts.
- Add handles are the lowest free slot; the brain keeps each slot's
  standing order so retires go out in the law's list order.

Nalati's AssemblyScript module must round as the engine's portable
math does, or its compare drifts by an ulp and then a branch. The math
twin (`encounter-brain-math-twin.test.ts`) pins it: AssemblyScript's
own sin, cos, atan2 and hypot each miss by an ulp, often; the
`portable*` functions there (portableMath.ts line for line: Cody-Waite
reduction, the fdlibm kernels, atan by halving, scaled hypot) match the
sim bit for bit over 4000 inputs. Only `Math.round` needed spelling
out, since JS rounds halves up. The module copies those helpers and
never calls AS `Math` for a transcendental.

Format 0.113 reaches this branch as a pnpm patch over 0.112.0 (the
commit before this one), so the commit lane's clean copy sees it.
