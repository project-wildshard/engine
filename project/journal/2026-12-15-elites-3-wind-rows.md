# elites-3: the wind host reads game/elites

HA18 (lane elites-3). Qyran's host used to read his lair, spec, offset,
strikes and rock from the server plan, out of the `elite.construct` and
`elite.entry` rows. That was the last engine reader of `elite.*` on the
server. Now it takes them from game/elites, the elite roster's own rows:
riding.elites' `wind` (profile, strikes, rock), in the same shapes the
plan used.

- If the roster carries `wind`, the host never touches the plan. A
  product built before this has no `wind`, so its host reads the plan as
  it always did. encounter-brain-wind-rows checks both cases.
- Nalati writes `wind` only when `elites` is on (Nalati, same lane). The
  off build is byte-equal to the earlier off build. The on build changes
  only in the roster's json and the index. On that build Qyran's product
  test still plays tick-equal against off, so the game rows are the plan
  rows.
- With this in place, the delete can also drop the plan path. See the
  refreshed delete patch.
