# A save from before Pine's quest fold restores after it

Lane zone-fix, 2026-12-16.

Pine's `questWasm` folds its quest chain into the life module it
already ships, and the quest table's step rules row carries the
decision. Lane zone-on found every proof equal but the save: a tick-900
save from a build without the switch was refused on one with it,
"Incompatible decision continuation". The coordinator's call was that
live saves must not reset, so the engine has to take the old contract.

I diffed the two decision contracts from real builds (scratch 0.119
toolchain, Pine plan/zone-on c8373b8, off and `WS_HA_PORTS=questWasm`).
Only two things differ. The King's encounter brain names the life
module, and its `shares` gain `quest.paid`, `quest.thanked`,
`quest.followStag` and `quest.talkMiller`. The quests gain the table's
`servers` row. The decision rows, the state and the host snapshot are
the same. The quest guest has no state slots, the chain's progress is
the player's flags, and the brain's memory is kept by name. So the
renumbered shares change nothing a save holds.

The save check now reads both contracts without the names the current
step decisions declare, and without the `servers` row. It applies this
to both sides, so it works in either direction. That row is the quest
server's config, which the `server/quest` section held before, and the
section was never part of this contract. Driftwood's `quests` adds the
same row with no decision, so the same check covers it. A name no step
decision declares, any other renamed share, or a changed program still
refuses.

`test/quest-fold-save.test.ts` was red first ("Incompatible decision
continuation"). It saves an unfolded world at tick 9 and restores it
into the unfolded world and the folded one (Pine's own step rules and
servers rows from the quest-wasm fixtures). It plays both on for 30
ticks and asserts the two hosts are equal apart from the contract
string. The shares rule has a contract-level test, because the fixture
world has no brain encounter. Pine's w3-ports.sh with `questWasm` on
is the end-to-end proof (W4-zone-int.md "zone-fix").
