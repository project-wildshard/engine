# quest-page: the page installs from its table row

Lane quest-page (HOST-AUDIT HA19). Pine's page still needed two plan
kinds, `quest.composition` and `quest.spawns`, only to say which owners
the page lends (ranged, animals, sounds) and which table spawns it
draws. Format 0.118 (61f8f653) puts that on the quest table's page row
as `entry`. `withTablePages` turns each such row into the very plan
rows the shard wrote, the way HA13 derives `world.movers` from mover
rows, so every installer, loan and `quest.spawns.<id>` moment runs as
before. A page named by both its entry and a plan row is refused. The
server's quest secret reads the same derived rows. The format patch is
now v0.116.0..61f8f653.

The Pine proof: Pine's test writes its plan off and on and its page
row's entry (`WS_QUEST_PAGE_OUT`), and `quest-page-entry-zone.test.ts`
checks the derived rows equal the dropped ones, canonical JSON, row
for row. Five runs of both new files: 6 s.
