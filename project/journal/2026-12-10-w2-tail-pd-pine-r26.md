# Pine r26: the Imperial Bull's rivals unranked again (lane w2-tail-pd)

Engine main pinned Pine r25 (0.0.24). In r25 the Imperial Bull's two rivals stood on the bull camp's rank elite:
1040/800 health and 27 a blow, where r21 (production's room) made them ordinary bulls at 260/200 and 18. Pine 0.0.25
(r26, 5be8c561, uploaded on v0.1.138) fixes that in the shard. The camp holds only the rivals, unranked; the bull is
its own declared row on rank elite. Pine's journal 2026-12-10-w2-tail-pd-rivals.md has the proof. Against the old
rows build: bull at dusk identical over 1000 rows (player dies at tick 955, as on r21), walk and four fights identical.

This pins r26 so that no engine release names the elite rivals. The shard-pin run (48701699854) made the two commits,
rebased here onto 0245718a0. All 187 engine test files that read Pine's pin pass on r26 (1507 tests). The release
lane for v0.1.139 waits on this pin.

The first push (fe5a052b2) sent only this journal; main-push kept the two shard-pin commits back (row 58). They go
in the next push with ALLOW_CARRY=1 (J381), as Pine r25's did in 5c2cce7dd.
