# elites-3: Kokbori runs by a brain

HA18, lane elites-3 (Claude). Kokbori, Nalati's howler, is the third elite
on the in-step brain, after Qyran and Aqbars.

- The pouncer's host became the roster's one brain host
  (`rosterBrainController`). A law brings its name, views, old save columns
  and own view effects. Aqbars and Kokbori are two short wrappers on it.
- She reads things no brain read before: where the player looks, whether
  they crouch, the grass where they stand, and her own last hit. That is
  format 0.116's `howler` piece (format 33e91a65), which rides the 0.115.0
  patch.
- The pack stays the roster's. Her effects on it (the regroup, the scare,
  the encircle) and her stagger are views, as Aqbars' signature is. No new
  verb.
- Her old save's `howlHit` may be -Infinity (never hit). Memory holds -1
  for that, as her old kernel's constructor did; the brain reads `struck`
  as -1 too, so the compare holds.
- Her rule is night, so the room harness sets the day clock to night before
  she stands.
- The reference and the AS twin both went green on their first run. To show
  the compare can fail, two breaks turn it red: a steer one nanoradian off,
  and a bite's touch argument moved.

The fold (Nalati 9b080fa, elites on) runs her law in the mounts module.
encounter-brain-howler-product plays the on build against the off build
tick for tick through all three plays, with both saves restored. Aqbars'
and the wind's product tests still pass on the same two builds.
