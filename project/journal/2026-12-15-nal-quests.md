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

## The chain driver's plains legs

The room's world (`openChainWorld`) now installs a chapter view's
chapters as `cellWorld` does, so a story that runs on each player's book
runs there. Such a story has no host quest: the driver reads the table's
first quest against the lead's flags. Its speakers stand at their
figures' feet and take only `story:` acts. A bond flag is a `tame` leg
and a carried round's flag a `carry` leg, each ridden by a pilot the
caller hands in (test/proof/plains/chainPilots.ts), since both are the
zone's riding. The tame stands the player 11 m off the stallion away
from its herd until it trusts, then the engine's taming pilot steps in
and leans with chapter one's gains; the carry stands the bonded horse at
a run-up behind the goat and rides in. Plain placement, as the driver
does for every leg; no trust, bond or round is granted.

On the served r24 pin the chapter completes in 5,118 ticks: talk elder,
tame, kokpar, talk elder. The test is gated (WS_PLAINS_CHAIN): CI has no
product for it, and it runs about 10 s.

## The delete (plan/nal-quests-delete, not applied)

A chapter view reads only its quest table rows: `chapterViewParts`
refuses a row with no `table`, the server's chapters key only on the
table's view row, and admission wants `quests/quests`. The server's
places keep `quests/content.json` in their list (a no-op once no head
ships it; it goes with the quest-kinds delete's place list). The plains
fixtures (test/fixtures/plains-*) read the three files of the r24 pin by
name: they move to `chapterViewParts` when the pin moves to a head built
with `quests` on, before this applies.
