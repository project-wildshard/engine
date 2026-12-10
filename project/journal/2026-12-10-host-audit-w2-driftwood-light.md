# HOST-AUDIT HA7: a toon look's light from the style (lane w2-driftwood)

Branch `plan/w2-driftwood-light`, a linked worktree of the lane's scratch engine clone
(`shard-driftwood/tmp/w2-driftwood-3/engine`; the engine's worktree cap is full), the way
lane w2-generic landed its painted half.

- Format 0.110 (`plan/w2-format-driftwood-2`) lets a toon look name no `lighting`: it reads
  the `look/look` style's `toon` preset, the lift, rim, cloud shadow and night the
  `ha7-look-style` repair writes there. The held arms' look and a `streamed-cover` stage may
  name none too and follow the look's.
- The snag is identity. `toonLighting` keeps one uniform state per lighting id; the toon sky
  animates it and the ground, the cover, the arms and the world updates copy from it. The
  old rows all named one id. Now one resolver gives the shard's row
  (`shardToonLighting`: `look/toon`'s own, else the preset under the engine's fixed id
  `look.style.toon:<slug>` since Codex r1), and every reader goes through it: the look and its ground, the sky,
  the held arms (`ownOrShardToonLighting`), the cover (`coverLighting`, the stage's id
  else the world's, carried on the assembly's cover port) and the `toon-look` world update.
- The preset has no sea level or cloud clock: the engine gives -10000 and 0, the numbers
  every old row wrote; a param the preset leaves out lights nothing.
- Read loosely: on the 0.109 pin every row names its own, read as before. Typechecked
  against the pin and against the format branch linked, `.tsc-layers` cleared each time;
  `test/toon-lighting-own-or-style.test.ts` admits both shapes and compares every uniform.

## The lazy sword

The page's lazy sword is admitted from the manifest's arms binding, which reads the shard's
authored arms file as it is, so it may still name the old lighting row after the shard moved
its light to the style. It then made a second state under the old id that neither the sky
nor the sea level writes. So once `look/toon` names no lighting, held arms follow the
style's preset even if they name a row; while the look names its own, nothing changes.

Proof (scratch harness, products built with the format branch linked, the nine proven
switches with and without the shard's `light`): in each build the look, sky, ground, held
arms, streamed cover, `toon-look` update and lazy sword resolve one state object, and all
ten uniform numbers are equal between the builds.

## Codex round 1 (on the format diff, two engine MUSTs)

- One fixed preset id was page-wide: a second shard's preset found the first's state, its
  numbers and its cloud clock. The id is per shard now, `look.style.toon:<slug>`.
- A cover only looked its id up, and only the look admitted the preset, so a shard with the
  preset and no toon look would throw. `coverToonLighting` resolves the cover as the arms
  (its own while the look names one, else the shard's) and admits the preset itself.
- The product proof reran after both: seven readers, one state, equal numbers.
- Codex round 2: prepared toon looks were cached by the authored look id alone, so two
  shards sharing one would hand the second's water the first's light while its sky used its
  own per-shard preset. They are keyed by shard and id now. (Format now refuses authored
  lighting ids under `look.style.`, the preset's key space.)
- Codex round 3: `createStreamedCover` preferred the row's own id again over the one the
  world resolved, so a cover still naming the old row in a preset shard would throw; the
  resolved id is passed in now. The lazy sword's rows never pass the format, so an authored
  row taking `look.style.toon:` is refused here too, by name. Held hosts cached by look id
  across shards (a SHOULD) stay as they were: a pre-existing cache, no user.
