# HOST-AUDIT, second engine lane, fourth session (2026-12-10, lane ha-engine2)

HA3's tape replay and HA16 (the view hosts), beside `ha-engine`
(releases, the format pin) and `ha-sdk` (API, sdk, uploads). Started
05:00 UTC; engine main freezes at 12:00 for the v0.1.135 cut.

## HA3: why every shard check was refused

`shard-check.ts` (LL6) compares two engine commits by dispatching each
shard's `ci.yml` twice. It sent the raw engine commits. Since QA 11-23-b
row 40 every receiver's `select-candidate.mjs` refuses a raw commit: a
`github:` install of it lacks the three boot stamps Git ignores
(`game/boot/{audio,bytes,versions}.generated.ts`), so it names the
`ring3/<sha>` packed commit to send instead. Only `ring-3.yml` (nightly)
packed; shard-check never did. So all three replays of the last two days
died at "Select exact Ring 3 candidate", and Driftwood (whose receiver
has no such guard yet) died one step later in its build, on the same
missing `audio.generated`.

The other three failures were downstream of that one:

- Nalati's `@typescript/typescript6`: its boundary step runs under
  `!cancelled()`, so it ran after the refused select, before any
  install. The package is in Nalati's own devDependencies.
- `test/fixtures/nalati-physics-original` is in Nalati's tree; a local
  copy without the install could not read it.
- `@wildshard/commons` in a worktree is the same missing install.

The fix: `ring-3.yml` takes `pack_only` (build the npm archive, push
`ring3/<engine>`, dispatch nothing), and shard-check packs each leg
first. `githubPack` reuses an existing `ring3/<engine>` (any nightly or
earlier check left one for two weeks), or dispatches the pack run,
follows its exact run id and reads the ref back. Either way the packed
commit's first parent must be the engine commit, or it refuses. Both
legs then send their packed commit, as the nightly does.

## HA16: what the view lane could not yet reach

The row's premise was "H9 done, the engine has nothing to build
first". Reading the three hosts against `view.program`'s ports says
otherwise. A view module moves what its owners lend: objects (as a
whole), bones, lent instanced draws (`batches`), looks, cells, tells.
The flocks both zones run sit in an `AmbientFlockDraw`: the island's
world assembly publishes it as an `ambient-draw` owner and an `object`
(its group, not the instanced mesh), and nothing lent the mesh, so no
view module could move one bird.

The first E step: `viewDraw(scope, id)` is the one resolver of a
`batches` row. A draw an owner lent (`lendViewDraw`, the arena fire)
wins; else the posed mesh of an ambient flock the scope published under
that id. A module can then write each copy's matrix and its 4-wide pose
attribute (`aAnim`: flap, head, fold, legs) in one batch. Resolved once
at build, so no frame cost.

What the view lane still lacks for the rest, so HA16's Z steps can be
sliced (none of it is a zone's motion):

- sound: a flock's calls are audio cues at a bird's position; a view
  frame has no cue output (HA7's view commands are lane-level only, not
  in `view.program` rows).
- the forest page's life is more than motion: its foragers and visitor
  flocks are shootable combat targets, its carcasses feed a harvest
  beat, its first sight writes the compendium. Those are HA15's G8
  creature rows, not a view.
- the quest page's views drive a chapter lead and quest spawns (actors),
  an achievement, the declared water body's live level (swimming reads
  it) and the server's secret projection (`nativeSecret.ts` reads the
  `quest.views` row). Only the mill wheel's speed, the pool's look
  params and the puffs are view; the rest is HA19's quest table.
