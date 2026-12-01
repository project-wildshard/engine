# Explore's unplaced zones refused at admission

> Written by: Claude (lane opus-qa5-explore), 2026-11-30

explore.wildshard.io (v0.1.107) never entered Mirror Salt, Glowfen or
Mossgate: the card sat on "Application modules, Reading build files" and the
console said `[boot] stalled {"step":"admission.assets"}`. The step name was
only the last progress the card painted. The page's boot timing named the
real stop: `app:product-admission` failed with `RangeError: Unknown built-in
instance: mirror-salt`, and the fatal card went up under the loader 4 s in.

Explore's inline catalogue lists the staging cook's zones in `shards`, and
those three have no placement and no grid cell. Admission already names a
save identity for a product the catalogue does not place (OF10a5,
`admittedShardInstance`), and `clientSource` already prefers it, but
`installManifestShardfile` asked `catalogueInstance` for a placement's
instance first, which throws for an unplaced slug. It now takes the admitted
identity when there is one and asks the catalogue only for a placed shard.

Pine Hollow is a different stop: it passes admission and fails `level.data`
on "sky declares ….sky.jpg but public/assets has no such file", which
FAST-ENGINE-RELEASE FER15 (81d9fabf6) already fixed on main after v0.1.107.

Guard: test/client-source-unplaced-zone.test.ts installs a catalogue that
lists Mirror Salt in `shards` only and enters it through
`installManifestShardfile`; before the fix it threw the live error.
