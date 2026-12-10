# HOST-AUDIT engine lane 3: ambush on a body with no senses (2026-12-09)

The grassland zone's senses port dealt 43 from hiding where its old
stealth host dealt 86. v0.1.134 made ambush hit only a body that senses
(a species with `senses`, or a body whose senses answered once), to stop
a standing archer doubling on every population creature. The zone's
wildlife rows carry no `senses` and are never asked, so the x2 never
fired; the parity test only passed because it bound senses to the
leopard by hand.

Coordinator's decision: a body with no senses cannot notice, so it is
unaware; ambush applies to it when the striker is hidden. So in
`worldSenses.ts` a sensing body keeps its rule (not aware of its
striker), and a body with no senses takes the ambush when the striker is
in cover (`cover(player)` holds at the blow). A standing archer in the
open still lands the plain blow on it, so v0.1.134's fix holds; noticing
is unchanged.

The parity test now shoots the shipped leopard as it is, with no
senses bound: the standing shot and the shot from hiding deal what the
old host dealt (the x2 from hiding).
