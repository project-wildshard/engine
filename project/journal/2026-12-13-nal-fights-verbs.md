# The timed and elite fights' brain verbs (HA18 0.115, lane nal-fights)

Nalati's last two fights, the night patrol (timed encounters) and its
elites, go onto the in-step brain as the King and the Titan did. Format
plan/nal-fights (b889c19b) gave the brain the pieces; this is the
engine's half of them, carried as the 0.114.0 pnpm patch until 0.115
ships (as pine-boss-2's was).

- A brain with `body: none` has no body of its own: it stands only
  adds, by variant (`variants`), and its body verbs move an add `who`
  names. `body` (stand) refuses on it by name.
- `day` and `wind` put the day clock's phase and the wind in the
  frame, from two new ports.
- `loose` [add] asks the brain's new `shot` entry for the arrow's aim,
  its seat in the hit fields; the host flies the arrow (the `arrows`
  port: the seat, the flight). No `aim` answered, no arrow: the old
  law's `shoot` was the same decision.
- `seatView` says a view at an add's seat (the tear, the shot cue).
- `lift` stands a body at a height (the wind elite's flight).

The `shot` call runs while its `loose` verb applies, so the call loop
is reached through a holder bound after it is built (the lint's
use-before-define, as the body brain's `bound` already does).

Failing first: test/encounter-brain-timed-verbs.test.ts (3 tests, red
on "names a posed body it was not lent"), green after.

The AS law tests (the Titan's four files, Pine's ground law) write the
whole verb table into their guests' generated rows, so the four new
verbs re-key three frozen guests; they are pinned again with sharddev
69d0f416 (WS_FREEZE_GUESTS=1), and the five files pass 15/15. The rest
of the brain tests pass but for the King's room tests, red the same on
the plan base (the pinned r24 product has no brain for him).
