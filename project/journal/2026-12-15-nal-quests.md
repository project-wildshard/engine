# nal-quests: the chapter view from the quest table

HOST-AUDIT HA19, Nalati's four names: `quest.chapter-view` and its three
files. Format eddac96f (on dw-quests-2's fb0ded2a) adds the quest
table's `chapterViews`, `chapterStories` and `carriedProps` rows and lets
the plan kind name its `table` row; the 0.116.0 patch is now
v0.116.0..eddac96f.

One reader, `chapterViewParts`, returns the view, its presentation and
its carried prop from the files or from the table rows, so the client's
chapter view and the server's chapters host parse exactly what they
parsed before. `productChapterView` is the server's key: the content file
where it ships, else the table's first view row. `withTablePages` stands
a view row's entry as the plan row it replaces, and refuses a plan that
names one too. The server's places read the view row where the content
file stood.

Not cherry-picked: gaps' 046e3a674 (typed derived rows) is a delete-line
change; on this line the plan kind still parses, so the derived chapter
view row is a plan row. At the quest-kinds delete it joins
`DerivedPageRow`.
