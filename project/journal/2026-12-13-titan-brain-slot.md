# The brain's memory is its view slot (HA18 G9, titan-2)

The Titan's view module (`titanView`) runs as a sim-read slot on the
server: it reads the fight's life, clocks, pose and spear, eases the
pose and writes `bend`, `raise` and `castL` back, which the law reads
on its next step. With the law in the brain, all of those are brain
memory, so the slot's sources and cells are memory columns by name:
`life/hp` reads the slot `life.hp`, a cell is the slot of its own
name. `brainSlot(lane)` is what a host hands `lendSimReadSlot`; no
fight is named. A non-finite write is refused, as a restore's would
be.
