# HOST-AUDIT HA27, engine leftovers (2026-12-09, lane ha-engine)

The v0 and v1 script hosts went in 6021d1372, but four comments and a
profiler regex still spoke of them. eliteFeature.ts and the server
headless proof no longer mention v1 bytes, v1 guests or ABI 0; the
decision harness says decision guest, not ABI-1 guest (its `ws_abi`
label is the format rename HA27 leaves to the format lane);
cell-profile.mjs drops the dead `ws_read` name from its host-port
bucket.
