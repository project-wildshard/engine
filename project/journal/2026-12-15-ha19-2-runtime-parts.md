# HA19 runtime parts from the quest table (lane ha19-2)

Pine's runtime document fed the quest composition five things: the step
rules, the death rows, the readings, the lead and the interactables. The
format (0.117, still a pnpm patch on 0.116.0) gives each a quest table
row, and `tableRuntime.ts` spells each back as the part the document held.

- The server row reads each part by section path. A `table` read of the
  quest table is the `interactions` row, parsed with the document's own
  table schema, so the kit's words (`lever`, `sluice`) stay the kit's.
- A page kit with `table` places the same row; the quest page views with
  `lead` draw the lead from the table's `leads`.
- The secret no longer needs the document: a row with table steps reads it.
- The decision contract drops the five rows, as it drops the spots: the
  document they came from was never in it, so a zone's hash and saves
  stay put.

The unit test holds the spelling; the product test compares a table build
against a document build where both are named (WS_QUESTS_ON/OFF).

The patch is refreshed to v0.116.0..c8779097: the server quest section
holds its own copy of the composition row, which learns the four reads.
On Pine (quests on, scratch toolchain) the product tests read every part
key for key, and the walk tape is identical off and on, replay exact.
