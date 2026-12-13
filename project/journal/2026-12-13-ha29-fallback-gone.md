# HA29: the old own-respawn fallback goes (lane eng-113)

> Written by: Claude (eng-113, HOST-AUDIT).

dca8c7972 let a fight that no `world/waypoints` post names keep its row's own `respawn`, because v0.1.145's cook
prefill refused proof-stranger r3 (format 0.101, live, no pin). That was on format 0.112. On 0.113 the engine reads
the API's copy on chain `e81c7744`, and that chain's `ha29-spawn-posts` lifts an old own place into a post and strips
the field. So the fallback can go, and `postedEncounters` refuses a fight with no post by name again.

Proof, on main with post145's 0.113 pin and the cabin doors on top and the fallback gone: all 30 live, staging and
preview heads the API serves, each played from its `e81c7744` copy (or its raw where the API lists no copy, as the
raw is already current), advanced 600 room ticks. proof-stranger's copy (19ddfa6a) is one of them, and so is its raw.
Focused suites (encounters, arenas, bosses, movers, doors, pins, cook version): 38 files, 146 tests green.
