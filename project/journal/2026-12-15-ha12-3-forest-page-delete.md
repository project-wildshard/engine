# ha12-3: the engine's `world.forest-page` goes (delete, not applied)

The forest-page installer entry leaves `CLIENT_FEATURES`; the kind joins
`RETIRED_KINDS`, so a plan that still names it is refused by name. The
scene-page row (engine-typed `ScenePageRow`, its interior now its own
`PageInterior` type) is the only way to install the page. Tests and
fixtures move to the new row and its `interior` key.

Apply after the format's delete (shard-format plan/ha12-3-delete) is
pinned and no served head names the kind (Pine uploaded with `scenes`
on). On the 0.116 pin it typechecks and lints; the tests whose fixtures
parse a plan with `world.scene-page` need the format with the row.
