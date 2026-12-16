# ha13: the grass-field row installs the meadow

Nalati's `world.meadow` row gets the successor that ha12-3 gave Pine's
forest page: `world.grass-field`, the same `file`, no zone noun. The
engine types the row itself (`GrassFieldRow`, beside `ScenePageRow`), so
it builds on the 0.116 pin and installs the row when 0.118 admits it. The
registry entry is the meadow's: same phase, rank, lifetime and installer.

The server used to read the field as the exact name `world/meadow.json`
whenever a native riding roster stood. It now reads the file the plan's
grass row names (either kind), and falls back to the old name, so a
field can live under `world/population-fields/<id>`.

The test does not compare pixels, which are noisy. It runs both rows
through the installer with a recording draw port and checks that the
reads, the drawn input and the published objects are equal call by call.
