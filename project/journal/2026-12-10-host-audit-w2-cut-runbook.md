# HOST-AUDIT Wave 2: integration and the cut runbook (lane w2-integrate)

Wave 2 ends in one format (0.110.0), one engine (v0.1.138) and one sdk (0.10.8) release (meta HOST-AUDIT "How we go
fast" rule 1). Five lanes build on branches. This lane merges them early and keeps merging, so the cut runs from
branches that already went together, with every command written down here.

## The -all branches

Each is a scratch clone of the repo's origin/main with every Wave 2 branch merged in (`--no-ff`, one merge commit per
branch, ALLOW_BRANCH=1 named in each body). They are pushed for the cut to read, never landed by hand.

| Repo   | Branch                      | Clone                                          |
|--------|-----------------------------|------------------------------------------------|
| format | `plan/w2-format-all`        | `shard-format/tmp/w2-integrate/format`         |
| engine | `plan/w2-engine-all`        | `engine/tmp/w2-integrate/engine`               |
| sdk    | `plan/w2-sdk-all` (local)   | `engine/tmp/w2-integrate/sharddev`             |

`engine/tmp/w2-integrate/remerge.sh` fetches and merges every moved head (format and engine `plan/w2-{pine,nalati,
driftwood,generic}`, sdk `plan/w2-sdk-*`, and each origin/main). It stops at a conflict. A `pnpm install` in the engine
or sdk clone puts the npm format back, so relink after one (the commands are under "The 0.110 pin, dry run").

### Conflicts so far

- format `src/format/breaks/0.1.0.6.json`: pine (HA19 compendium) and nalati (HA9 climate program) each append entries
  at the end. Both kept. `check:format-gate`: 59 changes, 22 breaking or review, all 22 named. `check:lock` matches.
- engine `project/journal/2026-12-10-host-audit-ha-pin.md` (add/add): pine and driftwood carry pre-land copies of the
  0.109 pin commits. Took main's landed text, which is a superset.
- engine `src/server/game/shardfile/nativeAssembly.ts` `sectionWorld`: main's `lookCurves` from `toonSkyDay(toon, days)`
  (b56af5b68) beside nalati's declared water bodies (HA10). Both kept.
- `plan/w2-nalati-weather` is already inside `plan/w2-nalati` (rebased), and `plan/w2-pine-camp` inside
  `plan/w2-pine`. Neither is merged on its own.
- Round 2 (12:40–13:10): format generic d2766d6d and nalati c8ab6c77 each appended to `breaks/0.1.0.6.json` again
  (kept both). In `docs/SHARDFILE.md` collections, nalati's rewards sentence goes first, then pine's guides and
  compendium bullets. Engine main 887a07da4 (w2-generic `installNativeClimate`) against nalati's climate program in
  `declaredClimate.ts` and `cellWorld.ts`: the union of both import lists. Native cells only, and program rows are
  skipped, so the two paths don't overlap. `paintedRows.ts` takes main's comment.
- The painted sky's held piece (coordinator, 12:40). w2-generic's b56af5b68 covers `look/painted`; nalati's
  ec51ea1fd covers world/forest-weather's painted `sky`. Different sections, so both stay. ec51ea1fd went to engine
  main alone as 01df6b4f8 (land.mjs, lane w2-integrate), with its comment's lane name removed for the zone-words
  lint. The held format commit (12a99a5, forest-weather painted sky `clock` optional) is re-applied as 41c93a74 on
  `plan/w2-format-nalati`.
- No schema id, registry key or validation code collided. Codex round 1 (read-only, cross-branch only): no
  cross-branch conflicts.

## The 0.110 pin, dry run

These are the 0.109 pin's steps (`2026-12-10-host-audit-ha-pin.md`), run without publishing:

```sh
cd engine/tmp/w2-integrate/engine
rm node_modules/@wildshard/format
ln -s ~/projects/games/wildshard/shard-format/tmp/w2-integrate/format node_modules/@wildshard/format
pnpm typecheck                                    # green
# package.json "@wildshard/format": "npm:@wildshard/shard-format@0.110.0" (uncommitted)
node src/scripts/cookVersion.ts --same            # Recorded cook 1.42.0 260fd461…, sameOutputFrom 44a525a6…
```

- The engine typechecks on the merged format with no change.
- The migration chain moves from `60a64779` (0.109) to `ef25a936` at format -all ea500b1f. That is
  `plan/w2-format-weather`'s second revision of the HA9 weather repair, with still 26 steps. Through 430e0ae4 it had not
  moved. So, as in 0.109, the API's refresh writes `ef25a936` copies beside the old chain's (`chain_copies`), and the
  engine's cook on the pin reads them from `migrationsByChain`.
- The golden cook gives the same output (digest `6d3b86ff…`). The pin records `sameOutputFrom` at 1.42.0, with no cook
  version bump.

The sdk clone links the same way: `packages/{sdk,dev}/node_modules/@wildshard/engine` point at the engine clone, and
every `packages/*/node_modules/@wildshard/{format,shard-format}` at the format clone.

## Results on the -all heads

Latest: engine `plan/w2-engine-all` b59d25f9f (main 887a07da4, pine f21687d8e, nalati ebc1331e5, driftwood
66f39a64e), linked to format `plan/w2-format-all` ea500b1f (pine d33710b0, nalati 41c93a74, driftwood e7773619,
generic d2766d6d, weather ae63d266), with sdk -all 50b0bbf42 (main, nalati, generic, atlas). Typecheck (engine and sdk)
is green. The cook gives the same output. Production play is 27/27, and every compare below is identical again on
this pair. The first round's numbers, on engine 2cd333e71 with format 9d72426a then 3de50691:

- Typecheck: green on both format heads.
- Cook record: unchanged at 1.42.0 / 44a525a6 on the link. With the 0.110.0 spec it records same output.
- Production play (`release-prod-play.ts`, 27 heads): **27/27** advanced 600 room ticks on 9d72426a and again on 3de50691.
- Zone switch compares on both format heads, each run printing engine 2cd333e71:
  - Pine `w2-camp-stream.sh` (old-3 vs hares on): proof tape both PASS. Walk 1440 rows and fights at creature:8, 4, 158
    and 164 identical, every event identical.
  - Driftwood `ha-port-compare.mjs` off5 vs all3 (every switch), 1200 walk plus creature:16 1800: 3240 ticks, 35
    bodies, player and bodies identical every tick, blows 15 and 15.
  - Nalati `ha-port-compare.mjs` b-off2 vs b-allc: the 1440-tick walk is identical, and the creature:0 fight is 3240
    ticks with 5 and 5 blows. `ha-ride-compare.mjs` WS_FIGHT WS_ACROSS: 13736 ticks identical, bonded at 12236 on
    both, 21 events identical, and the old saves restore in the new build identical.
- Full suite (`WS_FULL_SUITE=1 pnpm test:fast`): stopped by heavy-lane's 30-minute cap (exit 124) at load ~11, as the
  0.109 pin's run was. Seven files were red under load. Rerun with no load, six are green
  (`committed-fast-checks`, `water-motion`, `actor-projection-v2`, `native-group-rows`, `schema-code-memory`,
  `terrain-triplets`). `specimen-product-atlas` ("live atlas … release borrowed files") is red on a plain origin/main
  tree too, so it was red before this merge. Main's hosted `ci` is the full check, as the coordinator ruled for 0.109.
- sdk `plan/w2-sdk-all` (main d0aa572e + nalati 21004734), linked to both -all clones: typecheck green.
- Codex, format: round 1 (three branches) found nothing. Round 2 (generic) found one MUST, w2-generic's: the
  `ha6-day-sky` repair now writes `mode: 'fixed'` for a painted clock with `hold: true`, but the API chain id
  (`chainIdOf` hashes only step metadata) stays `60a64779`. Stored copies would keep the old output, and a stored copy
  is not repaired again because `world/days` is already filled. Fix (w2-generic): a new step id for the held-clock
  repair, which moves the chain. Copies per chain make that safe for live engines, but then the API refresh writes new
  copies, and the engine pin waits for them, as in 0.109.

A trap: `pnpm exec` in the engine clone reinstalled from the lock (pnpm's deps check before a run) and put the npm
0.109 format back under the link at 12:10:58. Runs after that read 0.109 until the link was redone. Every result above
was taken on the link (checked with `realpath node_modules/@wildshard/format`). Call `node_modules/.bin/vitest`
directly, never `pnpm exec`.

## The cut runbook

Run it in this order. Each step names the gate it waits on. Lanes: `w2-ship` runs it, and Opus fixes any red (engine
AGENTS.md).

The brief said "API chain copy" after the sdk. Engine's pre-push `format-api-gate.mjs` refuses a pin above what
api.wildshard.io serves (CP3, "API first"), so the API moves before the engine pin lands. With copies per chain
(api-server 16804a0, v0.42.0), that move breaks no live engine even though the chain id moves.

### 0. Freeze the branches

Every Wave 2 owner says done. Then:

```sh
bash ~/projects/games/wildshard/engine/tmp/w2-integrate/remerge.sh   # last merge; stops on a conflict
```

Push both -all heads (format's pre-push runs `pnpm check`, which includes the engine typecheck and the one-way counters).
Format's one-way test needs the sibling checkouts named, because the clone has none beside it:

```sh
cd ~/projects/games/wildshard/shard-format/tmp/w2-integrate/format
WS_ONE_WAY_ENGINE_ROOT=~/projects/games/wildshard/engine WS_ONE_WAY_SDK_ROOT=~/projects/games/wildshard/sharddev \
  WS_ENGINE_DIR=~/projects/games/wildshard/engine git push origin plan/w2-format-all
cd ~/projects/games/wildshard/engine/tmp/w2-integrate/engine && git push origin plan/w2-engine-all
```

### 1. Format 0.110.0: land, then publish

`land.mjs` rebases, which turns the merges back into a replay of every lane commit. In a rehearsal that replay stopped
on `breaks/0.1.0.6.json` at the first nalati commit, and would again at each later one. So land the -all tree as one
squash commit. When the -all head already contains origin/main, the squash has no conflict (rehearsed: the squashed
tree equals the -all tree). If main moved, run `remerge.sh` first.

```sh
cd ~/projects/games/wildshard/shard-format
node src/scripts/.kit/worktree.mjs new w2-format-cut && cd .worktrees/w2-format-cut   # plan/w2-format-cut at main
git fetch origin && git merge --squash origin/plan/w2-format-all
git diff --cached --quiet origin/plan/w2-format-all && echo "tree equals -all"
git commit -F <msg>     # "feat(format): Wave 2 fields (0.110)"; the body lists each branch head merged in -all
pnpm check:lock && pnpm check:format-gate
WS_LANE_NAME=w2-ship node src/scripts/.kit/land.mjs     # waits for exact-SHA ci, fast-forwards main
```

Then release from main (format docs/dev.md "Changing the format", step 2):

```sh
cd ~/projects/games/wildshard/shard-format
# notes: 1-5 author bullets (camps standsAfter + own ai stream, view puffs + world fields, quest guides and
# compendium achievements, mount stride/roads/thrown/dismount/spook, weather climate programs, encounter respawn
# optional with one post per encounter, held.ranged-feel deprecated)
../repo-kit/release.sh v0.110.0 --prepare --notes tmp/w2-ship/notes-0110.md
../repo-kit/release.sh v0.110.0 --finish        # after the release branch's exact-head ci
../repo-kit/release.sh v0.110.0 --published     # npm shows 0.110.0
../repo-kit/release.sh v0.110.0 --merge-back
npm view @wildshard/shard-format@0.110.0 version
```

`pnpm test:chain` needs a `corpus/format-versions/` fixture only for a new format version (`SHARDFILE_VERSION`). It stays
0.1.0.6, so none is added.

### 2. API on 0.110.0 (before the engine pin)

The api-server 0.109 move (`b29f5b1`, v0.42.0) is the pattern. No Neon migration is needed: 0034 `chain_copies` is
applied. The chain moves `60a64779` -> `ef25a936`, and the refresh writes the new copies beside the old ones.

```sh
cd ~/projects/games/wildshard/api-server     # main checkout, on main
# package.json "@wildshard/shard-format": "0.110.0", then:
pnpm install && pnpm check
git commit -m "build(deps): pin shard-format 0.110.0" -- package.json pnpm-lock.yaml project/journal/2026-12-1x-format-0110.md
git push origin main
../repo-kit/release.sh v0.42.1 --prepare --notes <notes> ; … --finish ; --merge-back   # the api's own train
git archive v0.42.1 | (mkdir -p tmp/deploy-0421 && tar -x -C tmp/deploy-0421)
cd tmp/deploy-0421 && pnpm install --frozen-lockfile && pnpm deploy:worker
curl -s https://api.wildshard.io/api/format       # package 0.110.0
curl -s https://api.wildshard.io/api/health       # shardFormat 0.110.0
```

Within minutes of the deploy, check that `migrationsByChain` names both `60a64779` (v0.1.137's cooks) and
`ef25a936` (the pin's). The over-24 MB heads stay identity. Only then land the engine pin, because its cook reads the
`ef25a936` copies.

### 3. Engine: one land window, the pin, v0.1.138

The window is one landing branch with every lane's work and the pin, landed once (rule 4). The last step on it is one
`pnpm test:fast`.

```sh
cd ~/projects/games/wildshard/engine
node src/scripts/.kit/worktree.mjs new w2-engine-cut && cd .worktrees/w2-engine-cut
git fetch origin && git merge --squash origin/plan/w2-engine-all     # -all must already contain origin/main
git diff --cached --quiet origin/plan/w2-engine-all && echo "tree equals -all"
git commit -F <msg>     # "feat(host-audit): Wave 2 engine readers"; body lists the four branch heads
# the pin, as f7dbe78e5 did for 0.109:
#   package.json "@wildshard/format": "npm:@wildshard/shard-format@0.110.0"
pnpm install
node src/scripts/cookVersion.ts --same     # 1.42.0 same output; sameOutputFrom the previous cookHash
pnpm typecheck
git add project/journal/2026-12-1x-host-audit-w2-pin-0110.md
git commit -m "build(deps): pin shard-format 0.110.0" -- package.json pnpm-lock.yaml src/cook/game/cook-version.json \
  project/journal/2026-12-1x-host-audit-w2-pin-0110.md
WS_FULL_SUITE=1 pnpm test:fast             # one full local run for the window (rule 4); re-run on exit 143/144
node --import ./src/scripts/bake-loader.mjs src/scripts/release-prod-play.ts "$(git rev-parse HEAD)" tmp/w2-ship/prod-play.json
WS_LANE_NAME=w2-ship node src/scripts/.kit/land.mjs  # format-api-gate passes once step 2 is live
```

Then only a red fix lands until main's full `ci` is green on that head. Then:

```sh
WS_LANE_NAME=w2-ship node src/scripts/release-now.mjs --live     # v0.1.138; one hour after v0.1.137's cut
```

After go-live, run server-release.md "Every release" 1–3: `release.preloaded` and no `release.failed` in production's
journal, the merge-back ran with no older `release/*` heads, and main is green on the merge-back.

### 4. sdk 0.10.8

```sh
cd ~/projects/games/wildshard/sharddev       # main
git merge --ff-only origin/main              # sdk 0.10.7 already merged back
# land plan/w2-sdk-nalati (and any later plan/w2-sdk-*) the sdk's way, then:
# every package.json naming shard-format 0.109.0 -> 0.110.0 (root overrides, packages/build, dev, kit, sdk, upload)
# packages/dev and packages/sdk "@wildshard/engine": "0.1.138"
pnpm install && WS_FULL_SUITE=1 pnpm test
git commit -m "feat(sdk): engine 0.1.138, format 0.110" -- package.json pnpm-lock.yaml packages/*/package.json \
  project/journal/2026-12-1x-sdk-0-10-8.md
git push origin main
../repo-kit/release.sh v0.10.8 --prepare --notes <notes> ; … --finish ; --published ; --merge-back
```

A patch: additive, so no codemod (`codemods/0.10.8` is not needed; the gate refuses a codemod named for a patch).

### 5. Shard flips and uploads (one batch, then the sweep)

Each zone repo moves to sdk 0.10.8 (the `wildshard-upgrade` skill), turns its switches on, and refreshes its goldens
(the `wildshard-goldens` skill: the walk tape checkpoint and the hero). It proves on 0.10.8 with the compare that its
lane ran, then uploads to staging and production together (HD26):

| Zone      | Switches on (`WS_HA_PORTS` → `ON`)                 | Compare                                  |
|-----------|----------------------------------------------------|------------------------------------------|
| Pine      | hares (camp own stream) + w2 quest views           | `test/w1-proof/w2-camp-stream.sh`        |
| Driftwood | camps, swell, posts, debug, stands, swept, verbs,  | `src/scripts/ha-port-compare.mjs` off    |
|           | tabs                                               | vs all, 1200 walk, creature:16 1800      |
| Nalati    | water, held, hud, weather, ride, camps             | `ha-port-compare.mjs` walk and           |
|           |                                                    | creature:0; `ha-ride-compare.mjs`        |
|           |                                                    | WS_FIGHT WS_ACROSS                       |
| w2-small  | sdk 0.10.8 + migrations + `wildshard check`        | the proof tape                           |

Then upload, run the shard sweep by hand, and check that the pin branches landed (rule 6). Those pins ride the next cut.

## What is still open before the cut

- Owners say done. Pushed by then: format `plan/w2-format-weather` (off nalati's), sdk `plan/w2-sdk-atlas`, engine
  `plan/w2-generic` and w2-generic's next lands on main, and Driftwood's second session (HA18 wake, unproven). Fold
  each in with `remerge.sh` and rerun the checks above.
- w2-generic fixes the Codex MUST (the held-clock repair needs its own step id) before format 0.110 is cut.
- sdk `plan/w2-sdk-nalati` rebases onto sdk main once 0.10.7 merges back. Then sdk -all is rebuilt from it.
- The squash landings (steps 1 and 3) run on -all heads that already contain the current origin/main.
- Main's hosted full `ci` is green on the landed engine head. The local suite can't finish under heavy-lane's cap on
  this machine.
