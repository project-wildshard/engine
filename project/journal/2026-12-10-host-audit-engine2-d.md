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

## HA3: the replay, run

`shard-check.ts --baseline b15f081c1 --candidate 39aca2625` (main with
the fix) over Pine, Nalati and Driftwood. Both legs packed by
`pack_only` runs (candidate `ring3/39aca2625` = 6379171d7, baseline
`ring3/b15f081c1` = 1f87f315e). Verdict **pass**: all three receivers
green on main (Pine 48477694047, Nalati 48477694277, Driftwood
48477693921: build, tests, the 1800-tick owned journey, product
admission).

The baseline leg was the wrong choice: b15f081c1 (just before the first
HA3 sweep) declares format 0.96.0, and the shards' sdk 0.10.5 needs
0.101's `./worldFieldBytes`, so Pine and Nalati could not build on it
(48477694350, 48477694088; Driftwood's passed). Those were the "red
Ring 3 candidate dispatches" another lane saw; they were the baseline,
not a fault in the shards. A baseline must be an engine the shards'
current sdk can build: their own pin (`installed-engine.mjs`, v0.1.134
`db7d3170c` today). A second run against it follows below.

The second run: `--baseline db7d3170c` (v0.1.134, the shards' pin)
`--candidate 2928a5568` (main with both of this lane's pushes). Verdict
**pass**, six of six green: on main Pine 48480209074, Nalati
48480209268, Driftwood 48480209014; on v0.1.134 Pine 48480209463,
Nalati 48480209112, Driftwood 48480209380. Same shard commits on both
legs. So HA3's engine changes since the pin (four comment sweeps, the
two fallbacks) leave the three zones' builds, tests and journeys as
they were.

## HA16: the format step

shard-format 0.103.0 (tag at 050708bf) deprecates the three kinds and
the page-life file (`views.ambient-life`, `views.quest-views`), no
migration. Codex's three rounds also closed holes in the delete gate's
usage record (`project/journal/2026-12-10-host-audit-ha16-format.md`
there). Not pinned here: that is `ha-engine`'s.
