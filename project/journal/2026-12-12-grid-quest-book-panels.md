# Grid quest book panels

- Nalati r17 (panels on) walked on staging with v0.1.144 had no Finds tab:
  Map, Gear, Settings only. r14's `bag.finds` plan row showed it.
- Not the data mode (Nalati's ShardfileClient computes `full`) and not
  `allows('finds')` (its `bag.tabs` names finds). In grid mode every home is
  an owned region, entered through `regionalRuntime`, which never builds a
  ShardfileClient, so `installQuestBookPanels` (only called from
  `ShardfileClient.play`) never ran. A plan feature ran on both paths, the
  widget only on the one-shard page. Same shape as HA9's climate and
  OF22e2's HUD, both of which needed a grid-side mount.
- Fix: `enterDataCellHud` takes the cell's folder and installs the quest
  book panels on the stay's context; `regionalRuntime` passes it.
  `data-cell-quest-book.test.ts` drives that install; it failed on main.
- Not done: liveSession's data-cell stays pass no folder, so a plain data
  cell's `quests` panel still draws nowhere in the grid. Nobody ships one yet.
