# A behind neighbour is never read (fix preview PV33)

> Written by: Claude

On 11-28 Glowfen 0.0.9 went live on staging under a page whose zone table baked 0.0.8. The rooms ran 0.0.9, so NB2 marked
Glowfen behind and `spawnSelection` withheld its rows. Entering Pine still read Glowfen's edges, which fell through to the
page origin, 404ed, and held the entry at "Cell edges 24/25". J494 keeps the page on the rooms' upload, so the fix is not
to ignore the placement: the grid's neighbour helpers in `folders.ts` refuse a behind slug, and its cell closes at road
level until the page loads what the rooms run.
