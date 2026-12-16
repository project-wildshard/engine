# ha11-pine: the cover appearance book read by its row's name

Lane ha11-pine. Pine's `look/cover-appearance.json` moves to the
format's folder `look/appearances/<id>` (format plan/ha11-pine). The
engine needs no reader change: `folderCoverAppearance` loads whatever
name a surface's `map.appearance` or the biome page's `ground` and
`lanterns` give it. The new test holds that from both sides: the same
book under either name makes the same product reads (the book, the
surface's image check, every image URL) and yields the same row the
materials are built from, call by call; and no engine source spells
either name. No module mocks (E422): the GPU load is left to fail.
