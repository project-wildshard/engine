# Driftwood r26 pinned before v0.1.146 (lane eng-113)

> Written by: Claude (eng-113, HOST-AUDIT).

v0.1.146's dry run warned: driftwood-isle r26 (0.0.25, `movers` on, lane post145) is live and staged, and main pinned
r24. A release puts every zone back on its pin, so the pin lands first. shard-pin wrote it (run 49084028369,
`plan/pin-driftwood-isle-r26`: 0324ff878 and a5fef637a); post145's landing stayed on a local main. This is the same
pin as one commit: shardfiles, catalogue, slices, the released save, both Ring 1 digests. The staging snapshot already
named r26. The register refeed: one-shard page features 26 to 25, as no pin names `world.movers` now.

On main's 0.113 engine, Driftwood r26's Ring 1 slice steps to the recorded darwin digest (cb01ecda), Brasscap's is
unchanged, and the register, pin, released-save, physics and door suites are green (7 files, 53 tests).
