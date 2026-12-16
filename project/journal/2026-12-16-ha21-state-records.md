# HA21: the saves row leaves its zone file

`state.adventure` read its saved-record policy from `quests/persistence.json`, on the page and twice in the room (the
chapter records and the chapters' bond and feat counts). `state.records` (format 0.118) carries the same policy in its
row. The page installs it in the same slot with the same progress binding and owner id; the room reads the row through
the server plan, else the old file. A plan naming both is refused. No save moves: the records sit in the same
`state/state` fields under the same instance, and the room's continuation is unchanged, so a save from either build
loads in the other (test/state-records.test.ts). The format patch gains the row. Lane ha21.
