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
