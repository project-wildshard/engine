# 2026-12-03: the full-ledger key that kept no phone encodes

- Red 7353a0fa94..6b1c046125: memory-client-build and nine-ring1-build
  hit the exact full-ledger key, then re-encoded phone 6x6 textures
  until their timeouts. The Brotli parts were fine.
- ci pruned `astc6-1` by age (`-mmin +180`), trusting a hit to refresh
  the time; 0a270d738 made a hit refresh only a day-old file. At
  ef8974c0fa the memory build read the nightly's 4-hour-old encodes,
  deleted them all and saved the exact v2 key without them.
- Both prunes now wait 1620 min (the day plus a job) and the key moves
  to v3. Guards: cook-kept-touch holds every workflow age prune to the
  touch rule; land.test runs the real prune on a 4-hour-old hit.
