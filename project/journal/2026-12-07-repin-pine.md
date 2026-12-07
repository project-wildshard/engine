# Re-pin Pine Hollow r20 (2026-12-07)

Pine 0.0.19 (shard-pine-hollow b3c6e564, sdk 0.9.21) is its v2 port
upload; staging serves it as r20. The Ring 1 slice and linux-x64 digest
come from shard-pin run 47861299317. Its darwin-digest job was
cancelled when no hosted macOS arm64 runner could be acquired, so the
darwin-arm64 row was recorded here on the MacBook the same way the job
does (pins install --ring 1, ring-step --update --only pine-hollow).
Pine's census KNOWN lines go: the census finds no ABI 0 or 1 module
left in it. Census, parity, slice and checkpoint tests pass, 110 of 110.
