# A page entry's figures name their catalogue (zone-on, lane f114)

zone-on found that Driftwood with `names` and `quests` both on is
refused: `quests.pages[0].entry.figures.catalogue: Invalid key`.
HA22 moved the figure catalogue and models into named folders, so a
composition row names them. A quest page row's entry figures (HA19)
had no place to name them, so the two switches couldn't both be on.

The format fix (0.118) lets entry figures name `catalogue` and
`models`, the same as a composition row. The engine's own `PageEntry`
type follows it here. The change is type-only: the readers already
take the composition row's names.
