# HA24 leg 2: every live zone, a phone and a second player

Lane ha24, 2026-12-15, staging v0.1.148 (4d6844ff6).

The two-player walk harness (`ha24-zone-walks.mjs`, built 12-11 on
`plan/w4-verify`, fixed 12-12 on `plan/phone-walks`) lands here. The
"stick reads 0" of 12-11 was the Simulator keeping the last run's
save: the "Pine" walk stood in Driftwood with no Name box. The proof
now wipes storage first, and the same idb swipe reads the stick at
0.71 on every zone, as staging-qa's Safari leg does.

One more fix today: a phone that fails never says its chat line, so
the peer sat out its whole 22 minutes. The walker now stops the peer's
process group when the phone fails, and every child on its own
SIGINT or SIGTERM.

Run: 25 of 25 grid zones passed, two players each (each drew the
other, body and Name, and read the other's chat line), the body
walked 3 to 9 m on the server on a 6 s touch. Pine r37: Name box at
32.4 s, play 14.2 s later. The first try at Brasscap hung at
`app:three-import` for 8 minutes with the Mac at load 12.9; the retry
passed in 28.5 s.
