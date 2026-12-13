# 2026-12-13: the grid home's Finds tab, for real this time

> Written by: Claude (pre146 lane, HOST-AUDIT). State: pushed.

Nalati with `panels` on drew Map and Gear and no Finds tab on staging, on
v0.1.144 (r17) and again on v0.1.145 (r20), which carried d8b1032a7.

nalati-2 put it on `LiveGridSession.enterDataPlay` (no cell folder for
`enterDataCellHud`), and left a draft patch. That path is real but it is not
Nalati's: `enterDataPlay` only serves plain data cells (no `runtime`, no client
page). Nalati's `runtime` is `{ kind: 'client-plan', binds: [...] }`, so the
live session admits it through the regional runtime. There, d8b1032a7's
install sat behind `hasDeclaredClientPage(declared)`, which is true only when
`runtime` is null. Nalati never passed it. d8b1032a7's own test called
`enterDataCellHud` directly, so the gate was never under test.

- `enterRegionalPageHud` (dataCellHud.ts) is the regional home's one install.
  A declared client page gets the HUD, tab rows and panels, as before. A
  compiled client-plan runtime gets its quest book panels only. Its runtime
  keeps the rest, and the one-shard page draws only the panels for it too
  (ShardfileClient's `full` mode).
- The panels read quests from the entered context's scope. That is where the
  plan's `quest.chapter-view` binds them (`bag.finds` reads the same scope).
  The stay's own scope would show every find as not found. The test proves this:
  read on the stay, the panel says 0 where it should say 1.
- nalati-2's live-session patch lands too: a plain data cell's `quests` panel
  now has its folder (the "Not done" line of d8b1032a7's journal).

Test: `src/client/game/grid/grid-home-quest-book.test.ts` (3 tests). It fails on
main for both entries, and it fails again if the panels read the stay's scope.

Not done: on the grid, a compiled runtime's `ui`/`widgets` HUD rows (Nalati's
day readout) still have no grid-side mount. The one-shard page draws them.
Nalati's `panels` switch can go on with the first release that carries this.
