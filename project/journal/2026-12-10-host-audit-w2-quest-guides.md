# HOST-AUDIT Wave 2: quest guides, page moments, view puffs (lane w2-pine)

> Written by: Claude (w2-pine). State: held on `plan/w2-pine`, for the Wave 2 window; reads format 0.110's fields off the
> rows, so it runs on the 0.109 pin with none.

The last one-zone quest view host (`quest.views`, questPageViews.ts) carried three things beside the views its zone already
moved into its own module: a chapter lead (an actor walking the player down a road at night), the puffs where it stood and
faded and where the night's spawn script said "puff", and a journal check. Format 0.110 gives the lead and the check rows
(`quests/quests` `guides`, `achievements[].compendium`); this is the engine half.

- `shared/game/quest/guideWalk.ts`: the guide's walk, the zone's lead projection ported number for number (wake within
  `first`, trot within `near` or `past` nearer the end, `trot`, `gone`, done past the last point).
- `client/game/quest/questGuides.ts`: each guide on each page, stepped after the world update as the lead was, its body
  moved by the same frame code, its `appear` and `done` committed as the chapter's decision rows committed the lead's. The
  step is read as a chapter observation reads it; `when`'s world on the page is the sky's night past half (the lead's own
  gate), and a guide's `when` that reads another world part is refused at install rather than read wrong.
- `client/game/shardfile/pageMoments.ts`: moments lent as page arrays (`quest.guides.<id>`, `quest.spawns.<owner>`): a
  count and a ring, so a module running at any rate takes every one.
- `view.program` `puffs` (format 0.110): a program's own dome puff pools, lent to its channels as objects `<id>.<n>`, so
  the zone's module bursts and fades them exactly as the engine's `DomePuffs` did.
- `client/game/quest/compendiumAchievements.ts`: an achievement counting the page's compendium filled, once.

Proof here: `quest-guides.test.ts` runs the old `installChapterLead` (its projection the same walk) beside a guide row for
4,500 uneven frames through appear, fades, a dusk cancel and done: bodies, yaws, moments, toasts, flags and sounds equal to
the bit. The zone's repo holds its own projection equal to the walk and its module's puffs equal to `DomePuffs`.

Not done: the old host, its schema and `installChapterLead` stay until Wave 3's deletes.

Later the same day, Pine's first build with the guide showed that the format names a guide's body by its declared
species id (`pine.creature.deer`), not by its kind. The page now looks up that species' kind and spawns it. An
undeclared species is refused when the page installs.
