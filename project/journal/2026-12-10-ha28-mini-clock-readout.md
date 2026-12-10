# HA28: a clock readout in the mini slot is the map's day badge (lane w2-nalati)

HOST-AUDIT Wave 2. Format's `ha28-hud-rows` migration turns a level manifest's `hud.dayBadge` into a `readout` row
(`slot: 'mini'`, `value: { read: 'clock.phase' }`, `format: 'clock'`), but the engine drew no `mini` slot: the row sat in
`waiting`, and a zone dropping the manifest flag lost its badge. The badge is the sun or the moon on the minimap's rim,
no text (N16 wave 6, Jake's pick), so a text clock in a HUD band would change the look.

Now a clock readout in the `mini` slot is the map's own glyph: `mapDrawsReadout` names it, the widget mount skips it (not
waiting), and the play page shows the minimap's day badge for it as it does for the old flag. The same `Minimap` code
draws both, so the frames are the badge's own whichever the shard declares. The flag stays read until HA28's D step.

Test: `src/client/engine/ui/declared-widgets.test.ts` (the badge row is the map's, a status clock and a mini timer are
not).
