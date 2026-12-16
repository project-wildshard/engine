# ha13: declared dressing tiers install the dressing

`world.dressing` is a plan kind with no fields: it only says "install the
dressing that `world/scenes` declares". Nalati is its one user. The
section already names both tier books, so the row adds nothing the
engine cannot read itself. As with mover views (`withMoverViews`), a
product whose `world/scenes` declares `dressing` tiers now gets the
dressing row from the engine, at admission. A plan that still names the
row keeps exactly one.

No successor kind is needed, so the format can delete the kind outright
once no served head names it. The test compares the admitted rows and
what the dressing step reads and exposes, with and without the plan row,
call by call. It does not compare pixels.
