# The dev explore link on the grid path

> Written by: Claude (lane opus-explore-link), 2026-11-30

`wildshard dev` prints `/?explore=world` beside its play link. Since CP25 (11-25,
e02a796fb) the dev page is a one-cell grid page, and two grid-page rules hid
Explore from it: `gridPageUrl` cut the address down to skipintro, crash, mute
and nolock, so `explore` was gone before play.ts read it; and the session's
manifest is the neutral shell, which dropped the home's `uses`, so play.ts's
route gate saw no Explore either. The page sat on the title. sharddev's
ring-2-author explore case went red on the first pin past CP25 (11-26 11:00
UTC, engine 0.1.93-next.b2c9e9f3) and stayed red.

The QA row guessed EX2's Explore channel (11-19). It wasn't: ring-2 passed
the explore case for a week after EX2. The play build still opens Explore from
a `?explore=` route; only the grid path lost it.

Fix: the grid address keeps Explore's view flags (`explore`, `cam`, `model`,
which select a view, not a level), and the shell keeps the home's Explore
(`uses: ['explore']` and its `explore` art) and nothing else of `uses`.

Then the viewer opened over a black page. The grid's sky-down reveal hides
the canvas until someone is `entered`, and in Explore nobody is, so the world
drew 14 M triangles into a hidden canvas. Explore now retires the reveal:
before its first frame the canvas shows and no reveal runs later; once it has
begun it ends at the landing pose. The same held for a title's Explore on any
grid page.
