# HOST-AUDIT HA14 (lane nine-items): Nine's items switch on real builds

Nine's `items` switch is built both ways (Nine `plan/nine-items`, sdk
0.10.14, scratch toolchain on format `plan/nine-items` for on).
`nine-items-product` reads the two builds: on has no `held/arms`, no
`weapons/jian-row.json`, no `models/held-cards.json`; the grapple
document holds the jian-row's rows and passes its contract; the
declared primary reads the same from the arms, framed by the new name;
the slot grammar takes the starter jian and the grapple tool; the
Explorer's held row book is the old cards file's rows. It runs only
when WS_NINE_ITEMS_OFF and WS_NINE_ITEMS_ON name the builds (x5 in
about 5 s locally).

It failed first on the format: the fei zhua's native tool row needs
`runtime.binds items`. Format `plan/nine-items` exempts a tool row that
names its held document (the grapple mode runs it); the 0.116.0 patch
carries that hunk.
