# HOST-AUDIT HA22: engine side of the first fixed-name cut

Format plan/ha22 (ff415274, for 0.117) drops ten registered JSON names
no served head carries and moves twenty more to generic families
(`scenes/<id>`, `directors/<id>`, `world/cards/<id>`,
`look/<id>-draw.json`). Engine source reads none of the ten by name and
typechecks against the branch unchanged (format linked locally).

Three tests claimed the old registrations:

- `approved-ground-inputs`: the `data/physics.generated.json`
  registration and exact-name tests go; the schema's bounds test stays
  (the schema is still exported).
- `approved-quest-complete`: the `quests/forest-story.json` row goes;
  runtime and content stay.
- `client-finds`: deleted. `bag.finds` reads a file no family admits
  now, so `clientFinds.ts` can't run on any valid product. The reader
  and the format kind go with HA19's `quests.zone-kinds` delete.

All three edits pass on 0.116.0 as well, so this lands with or before
the 0.117 pin. The related suites (directors, scenes, posed tiers,
weather and dressing families, specimen products) pass on the branch
except the ones that need fetched pins, which fail the same on 0.116.
