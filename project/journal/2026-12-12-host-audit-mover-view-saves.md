# HOST-AUDIT HA13: a mover's view is no part of a save (lane w4-renderer-2)

Driftwood's `movers` switch writes each mover row's `view` (the drawn owner its client poses) instead of the
`world.movers` plan row's bindings. Proving it, the ticks matched every tick, but every save from a live base room was
refused by the switched build: first the decision guests' contract ('Incompatible decision continuation'), which holds
the mover rows whole, then the mover role's ('Incompatible mover role continuation'). The view is presentation, so both
now read a mover row without it, the same way HA18/HA19 left an encounter's flags, respawn and panel out.

With this, Driftwood base into `movers` and back, saves at 5000, 19000, 19900 and 20680 on the shrine tape, all restore
and play on equal every tick (67, 34, 27, 11 events). Any other change to a mover row still refuses. This has to be in
the served runtime before Driftwood ships `movers`, or live rooms lose their saves at the switch.
