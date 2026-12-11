# HA19 page side: a zone's boss bar, toasts and score from its fight's own panel (lane dw-ha19)

Driftwood's Captain already wakes and wins on his encounter's own `flags` (HA18), but the page still read the chapter's wake
file for his bar, the wake and dead toasts, the combat score and the sting, and the quest page took its finale anchor from
it. That file and the server chapter's `wake` are the last of HA18/HA19's names there. Built ahead on `plan/w3-dw-ha19`,
for the next cut; format `plan/w3-dw-ha19` carries the fields.

- **A boss panel may speak.** `ui` boss panel rows (declaredHud.ts) read three optional parts: `captions: false` (no phase
  captions), `lock: false` (no weapons held through the intro) and `on: { summoned, won }`, each a cue (toast, sting,
  combat score) the page's new `cue` port plays as a quest's effects do (`play.hud.toast`, `play.music`). `summoned` and
  `won` are BossRowBar's own moments, heard only as they happen in view. Card lines may be empty (format widens them).
  The chapter's bar said no title, retry or captions and held no weapons; with these a panel draws it the same.
- **Saves ignore the panel.** `panel` joins `flags` and `respawn` in `encounterSaveContract.ts`: an encounter gaining its
  page panel is a page's bar, never the fight's state, so a live room saved before the switch restores after it.
- **Saves ignore place guides.** The decision host's contract holds `quests/quests` (less its achievements), so a
  place guide row refused every save across the switch (`Incompatible decision continuation`). It is each page's
  pointer, never a server's state: the contract leaves `placeGuides` out too (decisions.ts), and with none the
  contract's text is unchanged.
- **A finale with no wake file.** The quest page with `files.director` and no `files.encounter` takes the reward anchor
  from its own director and lets each frame's director cues go (they had one listener, the wake row).
- **The server's chapter may name no wake.** No wake row: no cue is checked against one, nothing is summoned or filed
  (a fight with its own flags already did neither).
- **Place guides.** `quests/quests` `placeGuides` rows (placeGuides.ts) install the quest page's place guide with their
  own schedule and height, lent to view programs as `quest.placeGuides.<id>`; else the discovery file's `guide` as before.

Every new field is read loosely (`Reflect.get`, casts), so this typechecks on the 0.110 pin and on the branch format. The
proof is Driftwood's (its journal, `ha-port-compare.mjs`, `ha-saves-across.mjs` and a browser look).
