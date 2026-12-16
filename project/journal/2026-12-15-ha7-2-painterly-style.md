# HA7: Nalati's painterly light from the look style

Lane ha7-2. The format's `ha7-look-style` repair already writes the
`look.painterly` page row's shade tint and rim colour as `look/look`
`style.lighting` preset `painterly` (`shade`, `rim`), but the engine
only installed the light from the row (`clientPlan.ts`'s feature).

Now the client plan's admission adds the row the preset stands for
(`looks/stylePainterly.ts`, beside `withHeldRows`): a plan that names
its own row keeps it; a style with another preset or none adds nothing.
The preset has no wind, and needs none: the page's painterly update
writes the world's wind into the uniform before every draw, so the
row's wind never drew. `warm`, `floor` and `wet` (admitted, written by
no shard) refuse by name until something reads them.

`test/ha7-painterly-style.test.ts`: on every pin with the row (Nalati
only), the plan with the row out and the style the repair writes admit
one painterly feature, and installing it gives the same uniforms after
the first update and the same painted sun as the row. Programs do not
depend on the row (it sets shared uniforms only). About 1 s.

The format's step says `affects: []` ("the engine reads none of it
yet"): with this reader the fill can change a drawn light where a shard
drops the row, so the format should name `look/look` there before a
cook relies on it. Not changed here (format is f114's train).
