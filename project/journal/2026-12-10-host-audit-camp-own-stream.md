# 2026-12-10: a camp's own ai stream (HOST-AUDIT Wave 2, lane w2-pine)

> Written by: Claude (w2-pine). Held on `plan/w2-pine-camp`, read loosely so it runs on the 0.109 pin; the format
> field (`camps[].stream`) is on shard-format `plan/w2-format-pine` for 0.110.

Every hunt, skirmisher, guardian, grazer and herd/pack member drew from the room's one `ai` stream. A forest port
added a camp of 44 hares (shootable bodies replacing a page-only crowd) and every later draw of every other body moved:
the walk parted at tick 78 and the bear fight went 50 blows to 44. Wave 1 shipped that on a 40-seed distribution
proof; this restores tick equality.

A camp saying `stream: 'own'` gives its bodies' brains a stream of its own, seeded from the room's seed and the camp
id. Hunts read it through `campStreamOf` (they hold the camped creatures); the data brains that see only spawn rows
read it through `bodyAiStream`, bound once a host by both install paths. A camp saying nothing keeps the shared stream,
so the ports already proven tick for tick on it (the island's herds, the forest's herds and elites) don't move: the
three camp-port tests pass unchanged. Group-level draws (a pack's shared roll) stay on the shared stream.

The stream has to be saved or a checkpoint can't replay it. The first cut put `camp:<id>` names into the room's named
streams, which changes the locked `shared/sim.snapshot` shape (version 7, migrate[6]) and every ring-1 digest (the
version is in the bytes). The streams live in one sim adapter instead (`camps.streams`, made with the first camp
stream), so a room with no own-stream camp snapshots byte for byte as before: no save version, no digest refreeze.

Proof on the forest (its scratch clone, this branch linked): with hares on, the walk (1440 rows) and the boar, elk,
bear (50 blows) and elite fights are identical row for row to the old build with every port switch off, and the proof
tape's checkpoint replays exactly.
