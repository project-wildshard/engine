# HOST-AUDIT, second engine lane, seventh session (2026-12-10, lane ha-engine2)

The forest zone's last HA16 pieces, so it can drop `page.life` and `quest.views`. The coordinator settled four calls
(the skinning beat on two generic primitives, the hares by what the old host let a player do, the pool meshes as plain
scene pieces, the trigger band's edges). This file follows the session.

## View sounds, rebuilt

The port map said the view sound reader waited in this worktree for the format pin. It wasn't there any more: no
commit, no stash, no patch held it. So it is written again, and it reads the program's `sounds` off the rows (as the
posed draws and two attributes do), so it lands on the 0.101 pin. The lane already carried view commands and an
owner's `admits` (d58a449bf); the program now declares `view.sound` (103) at the rows' capacity, admits a record only
for a declared cue, a gain 0 to 4 and either a world point or zeros, and plays it through `app.audio.cue`. A cue is a
cue: a shard routes it to its bank like any other.

## The timed harvest

The skinning beat was one zone's page-life hook: it stowed the gun, showed the knife, timed the drops, tipped the
camera, cut twice, kicked the view. Two parts of that are a harvest any zone would want, the rest is choreography:

- A species' `harvestTime` (format 0.106: `seconds`, `tool`, `keep`) makes the page hold the player that long before
  it asks for the drops, the weapon stowed, the shard's held tool shown, one kneeling step. `keep` leaves the body for
  whatever comes for it (the forest's ravens); without it the body fades after, as an untimed harvest's does. A
  species without one harvests at once, through whatever hook the page had before, so an old build with `page.life`
  plays as it did.
- Every page lends its view programs a `harvest` value (`active`, `elapsed`, `seconds`, the body's x, y, z, `count`),
  stepped by the hold's own system, which view programs now run after. The camera's place and pitch join `viewer`.
  So a module can tip the view, sound the cuts and spring the kick on the same clock the hold keeps.

The held tool's beat now names its length alone when it is a hold's: the knife's own marks (rise, cuts, drop) belong to
its motion program, which a shard can bake.

A species slot can now `tint` its body's coat (a share of its own colour) and `fade` it, so the ravens' carcass rules
(dim when skinned, fade when the birds leave or after four minutes) can live in the shard's module too.

## Attached scene steps

The beaver pool's two meshes were a scene step the world never added: the quest views took them from the scene handles and
drew them in their lent looks. Now a step with `attach: true` (format 0.107, read off the row so the 0.101 pin passes it
through untouched) puts its root in the world like a models step does, and each part it publishes is lent to the page's
view programs as an `object` by its published id, held per product for as long as the scenes' owner lives. The view
program's `object` port tries the entry owners first, then these parts. No WaterSurface needed: those rows wrote no
per-frame params, so a plain mesh in the look draws the same.

## Gentler slot writes, an optional tool

A view program lands its whole channel bank every frame, so a module that dims one carcass writes `tint` 1 to every
other slot each landing. That must not stomp a hit flash, so a slot's tint now writes only when its share changes, and
a body never tinted ignores 1; a fade fires once. Codex (format round 1) objected that a timed harvest's tool leaned on
the deprecated one-shard `held/equipment`: the format no longer requires it, and the engine shows the tool only where
the shard has held equipment (`HeldEquipment.find`), else the hold runs with no tool.
