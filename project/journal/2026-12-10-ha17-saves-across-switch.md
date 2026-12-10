# HA17: a room saved under the old ride law keeps its riders (lane w2-nalati, fifth session)

The ride switch moves a live room's seats from the old law's step (the plan row's own id) to `riding.declared`. A
restore matched adapter ids exactly, so a room saved before the flip would have refused to come back. The coordinator's
call: live rooms keep their riders and bonds, so the new reader takes the old id.

- `SimHost.adoptAdapter(from, to, convert)`: the generic half, beside `retireAdapter`. A continuation saved under `from`
  restores into the `to` registration through `convert`; the next save writes `to`. A registered, retired or already
  adopted id refuses.
- `adoptMountedSeats` (declaredMountStep.ts): on a restoring host, a saved continuation nobody registers that parses as
  the old law's seats is adopted into the declared step. The lead's seat and each other player's become seats (on a
  mount) or `afoot` rows, the walk's clock and choices go with them, and the old poses become strides for the bodies whose
  species keeps one. Bonds were never in that continuation (the quest book and the room's bodies hold them), so nothing
  else moves.
- `test/mount-seat.test.ts`: the old law saved mid-ride (tick 400) and on foot (730), restored in lent seats, goes on
  equal every tick for 300 ticks, and its next save is the declared step's. `test/sim-retired-adapter.test.ts`: the
  adoption on its own.

On the zone (Nalati, `src/scripts/ha-ride-compare.mjs` with `WS_ACROSS`): a save from the shipped-shape build at breaking
tick 250 and mid-ride (tick 12536) restored in the switched build played 8715 and 1200 ticks equal to the old build's own.
