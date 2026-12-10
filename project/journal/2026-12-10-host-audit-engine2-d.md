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
