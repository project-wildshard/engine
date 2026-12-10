# HOST-AUDIT HA19/HA28: panels over the quest book (lane w2-nalati, sixth session)

The second session left one gap for Nalati's finds and chapters: panels already repeat over values, but nothing served
a quest table's `collections` and `chapters` to a declared panel. `quest/questBookPanels.ts` is that source and its
drawer: `questBookValues` (pure) gives each collection its finds found, count and rewards reached, and each chapter
its quests done and whether it is the one in play; `installQuestBookPanels` draws every `ui/ui` panel with `source:
quests` in the Bag, on its own tab when a tab row opens it, else on the Finds tab where `bag.finds` drew. In the Bag
the tab is the frame, so a panel's body rows draw straight into the tab's page, as `renderFinds` did. A template node
may now carry an `icon`, drawn as the engine's own panels draw theirs (`innerHTML` of `icon()`), because no template
could put an SVG in a sticker. Format: plan/w2-format-nalati 5c9e6a3. The DOM proof against `bag.finds` is the
shard's (`src/scripts/ha-panels-compare.mjs`).
