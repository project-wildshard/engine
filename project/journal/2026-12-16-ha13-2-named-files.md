# HA13 (lane ha13-2): Driftwood's named files need no engine reader

Driftwood's baked plans, building life and streamed cover take the
format's folders (format plan/ha13-2, 0.118). Each engine reader already
takes the bytes of the file its row names (`bytesOf(product, row.source)`
for the plan, `product.file(stage.file)` and `lifeRow.file` in the world
assembly), so a rename changes nothing the engine draws. The test holds
that and that no engine source names a file of either family, so the
delete is format-only. It cannot fail first: there is no engine change.
