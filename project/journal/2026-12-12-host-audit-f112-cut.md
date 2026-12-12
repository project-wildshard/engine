# HOST-AUDIT R2: the 0.112 bulk cut (lane f112-cut)

R2 is one format (0.112.0), one API, one engine (v0.1.144) and one sdk (0.10.11), carrying every lane's work proven by
the cutoff (HD44, "less releases, more bulk work"). Steps as in `2026-12-10-host-audit-w2-cut-runbook.md` and
`2026-12-11-host-audit-w3-cut.md`, from fresh clones (`engine/tmp/f112-cut/engine`, `shard-format/tmp/f112-cut/format`).

## What rides

Engine, one squash on main 45ba4eeca (v0.1.143's journal head):

- `plan/f112` 23b6c93d0: HA19's boss panel voice with no wake row and place guides out of decision state (a7ad09e93,
  95fa0b6a8), HA11's bake read with no population (5e88e3e47).
- camps-sky e3e45c47b and 70ea7b737: packed day photos need no unpacked image; the server clock reads the photo row's
  curves when the keyed look is gone.
- w4-renderer 689633b1a and 0ed178060 (the final version lane w4-renderer-2 handed over): the forest page without
  ground, scene surfaces' look properties, the key light and viewer graph inputs, the celled culler's resident tiles,
  and HA13's mover rows naming a view.

All read the new fields loosely, so the squash typechecks on the 0.111 pin and on the 0.112 format.

Format (its own journal): `plan/f112`, the held `wake` optional, the packed photo, HA12's floor and cells, HA13's
mover view.

Left out: the w4-deletes series (HA18 wake row, HA19 `bag.finds`, HA17 `riding.mounted`): their pins (DW r20, Nal r14)
still name the rows, and the engine's own gate refuses them (J486). They ride once the switched uploads are pinned.

## Gates on the integrated tip (af9e2d7da, format f112-cut linked)

- Engine typecheck green on npm 0.111.0 and on the linked format (forced rebuild).
- Format: lock, breaking gate against v0.111.0 (34 changes, 6 breaking or review, all named), the one-way counters
  (server hosts 15/15, page features 27/29, sections 16/16, file families 67/68, zone nouns 7/7: nothing rises), 313
  test files. Its engine typecheck reads engine origin/main, so format pushes after this land.
- Production play (`release-prod-play.ts`): 27/27 advanced 600 room ticks.

## Main red, fixed forward (b6a5f925b)

05b629240's `test/graph-view-inputs.test.ts` compiles the `keyLightColour` and `viewerPosition` graph ops, which only
format 0.112 admits; on the 0.111 pin main's `ci` (tests (5), run 48985509722) refused them. The w4-renderer lane had
run it with format linked only. b6a5f925b skips it until the pinned format's `GRAPH_OPS` names both, so the pin turns
it back on by itself: on the pin it runs and passes (not skipped). Main `ci` 48987778697 green.

## The proofs (scratch clones, linked to these clones' engine and format)

- Pine (e1856e2 with the floor diff and the packed-sky patch), `w3-ports.sh` base against `collision,sky,floor` all on:
  both tapes pass; walk 1440 rows, fights at creature 8, 4, 158, 164 (1500 each), rivals (1000 rows, 22 events)
  identical; the rain beat equal on every field; the tick-900 save restores on both, bodies identical for 900 ticks.
- Driftwood (6f5bbeb), base against `panel,unwake,gulls`: walk plus fights at creature 22 and 6 (3240 ticks, 27/27
  and 21/21 blows), the shrine journey (21,107 ticks, 85/85 events, the Captain dead at 20,986) identical every tick;
  `ha-saves-across.mjs` base into all three and back, saves at 5000, 19000, 19900, 20680: all equal (67, 34, 27, 11).
- Nalati (21ac618), camps off against on: walk and pack 3240 ticks identical (5/5 blows); ride, taming, stealth and
  the old saves (13736 ticks, bonded at 12236) identical; the elite (41500 ticks) identical.

## Format 0.112.0 and the API

- Format main 058c628 (one squash, tree equal to `plan/f112-cut`), release tag 43985ff8, npm 0.112.0 (publish run
  48989255113), merged back. The chain does not move: `chainIdOf` is `c8e69560` (24 steps) on 0.111.0 and 0.112.0.
- api-server d3f75e5 pins 0.112.0 (no Neon migration, no new copies: same chain).

## The pin

One commit: `@wildshard/format` 0.112.0 from npm, `'world/native-collision': []` in `SECTION_HOSTS`
(`test/host-ruler-roots.test.ts` wants exactly the pinned format's sections), and the cook record: same output at
1.42.0, `sameOutputFrom` b5d81cce. Engine typecheck green on the install.

## The train, v0.1.144

- First start (16:48Z) held in seconds: `release-train.ts` finds repo-kit at `<root>/../repo-kit`, and a clone under
  `engine/tmp/<lane>/engine` has none beside it. A scratch symlink fixed it; clone trains need one (or the train should
  read repo-kit beside the main checkout).
- Restart 16:58Z: prepared bb999a4639 from 2032baa448, production page uploaded before the tag (FER10, 135 s), staging
  tag and both client archives verified 17:12Z, staging release serial 210 passed.
- Held 17:58Z at staging go-live, FR-A19: 13 staging heads (driftwood-isle 8fe57d5b, 12 open plots; zones-small's
  staging uploads) had no packs for bb999a46 after 45 min. Not a slow cook: the worker's every try ends "Pending
  shardfile answered 404" (the api's `/uploads/<id>/source`), retried each poll. zones-small found the api bug
  (`pending()` offered BF4 recooks of live uploads that `source()` refused) and shipped api v0.42.4 (0f6cc6d). The
  worker's backoff (in memory) was then up to 80 min, so I restarted `wildshard-cook` with the agents' sudo rule
  (vps-setup MS3.3; the rule names the bare unit, not `.service`). All 11 remaining heads cooked on the first poll.
- Resumed 19:17Z with the same `release-now --live` (the ledger skipped clone and page upload). Staging QA PASS
  (10.9 min), staging live at rooms/210, npm next 0.1.144-next.bb999a46, tag bb999a463, production page live,
  Doctor, placed zones, cook, merge-back 35ce4f046; exit 0 at 20:29:47Z (221 min train start to merge-back, two holds
  inside). npm latest 0.1.144 showed on the registry at about 20:42Z, 12 min after the publish run, as with 0.1.143.
