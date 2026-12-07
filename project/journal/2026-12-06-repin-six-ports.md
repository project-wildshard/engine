# Re-pin the first six witness-free shards

> Written by: Claude (opus-wasm-ports), 2026-12-06

WASM-HOST H13 cutover, first batch. Glowfen 0.0.10 (r10), Mirror Salt
0.0.10 (r10), Brasscap 0.5.22 (r20), Dunes 0.0.10 (r11), Driftwood
0.0.14 (r15) and Mossgate 0.1.26 (r30) uploaded to staging as ports
with no ABI 0 or ABI 1 script left, so their census KNOWN entries go.
The census, script parity, pin-local and both ring-slice tests pass on
the new pins with no fixture re-cut. Sky Reach, Nine Dragon and Nalati
follow as they upload; Pine after sdk 0.9.21.

The first land stopped on the push gate's Ring 1 digests: Brasscap's,
Dunes' and Driftwood's slice and digests move with their pins. Engine
shard-pin recorded them (linux on its runner, darwin on the Mac job);
their rows are folded in here, and ring-step matches all three.
