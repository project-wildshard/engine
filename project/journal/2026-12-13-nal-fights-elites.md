# Elites: one primitive in game/ (HA18, lane nal-fights)

HA18's done-when says the elite code under engine/ai/ lives in game/ as the one
elites primitive. So the roster, kernels, lifecycle and continuation moved from
server/engine/ai to server/game/elites; the script, the brain and the
EliteCore system moved to shared/game/elites; the client controller and entry
moved to client/game/elites. Nothing in them changed but their imports.

The old package export keys (./ai/eliteRoster, ./ai/eliteScript and the rest)
still resolve, now to the new files: the sdk's internal shims import them by
those names, and the sdk rides a later train. The delete step drops them with
the timed and elite words. New ./game/elites/* keys sit beside them.

Two small follow-ons: the isolated-declarations test maps `server/game/...`
names straight (not under engine/), and the Pine product test is now the
"ground" product test, since the zone-words lint counts file names.

Proof: 205 tests in the moved files and the declarations test pass; the 26
elite test files pass but for 9 cases that fail the same on the plan base (the
King's old room fight is gone there, and the pinned r24 product has no brain
for him). typecheck (bar the next commit's failing-first test), lint and
check:saves are green.
