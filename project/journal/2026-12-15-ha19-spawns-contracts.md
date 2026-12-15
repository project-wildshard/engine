# HA19 quest spawns and contracts from the quest table (lane ha19)

Pine's quest composition still read two zone files: the runtime document's
`spawns` (what the page hears of the night script) and the contracts file.
Format 0.117 (`plan/ha19` dfaa45c9, carried here as a pnpm patch on
0.116.0) gives both a home in `quests/quests`.

- A `quest.spawns` client row that names `spawn` reads the table's row
  (`tableSpawns.ts`) and spells the old spawn rows from it: a cue with a
  sound plays it, a cue with none is the page moment a view module draws.
  The puff look had no home and is dropped; the legacy dome views draw no
  puff for a table spawn. A row names one of `spawn` and `source`.
- The server composition reads the board through a section path, which it
  already could. A page board with `table` reads the same row
  (`tableContracts.ts`).
- The decision contract drops `spawns` and `contracts` as it drops spots and
  place guides: neither is executable state, and switching a zone over must
  not change its contract hash.

The unit test holds the spelling; the product test compares a table build
against a file build where both are named (WS_QUESTS_ON/OFF).
