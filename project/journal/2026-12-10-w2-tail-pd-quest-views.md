# An absent body is outside every region (lane w2-tail-pd)

Pine 0.0.24 shipped with `QUEST_VIEWS_WIRED` off: with it on, a room threw `Decision world: absent actor` on its
first region trigger (the hollow log's, the first any Pine build ships). The decision observer (`decisions.ts`
`observe`) asks every region for every declared actor's place each step. `inside()` got the place through
`position()` and `actor()`, which throws when the declared name has no body in the sim. Since camps (HA15) the roster
names every body a camp stands, and one that is not standing (in the King journey `creature:0`) has no body. One
throw is a whole step lost, so the room stops.

The fix: `inside()` answers false for a declared body with no body in the sim. An undeclared handle still throws
(`unknown actor`). Only steps that used to throw change: the observer publishes a leave when a body that stood in a
region goes, and an enter when it stands there again; a guest's `inZone` read and the actors-in-zone query count it
out. A zone with no region trigger never calls `inside()` for a body, and no save shape changes (the `zones` keys are
the same set).

## Proof

- `test/decision-simulation.test.ts`, new case: a body removed from the sim mid-run leaves the region, the step does
  not throw, and it enters again when it is back. Without the fix it throws `absent actor`.
- Pine main f9446d4 in a scratch clone, `QUEST_VIEWS_WIRED` on, this engine linked, built (1158 files):
  - `test/ci/king-declared.test.mjs` passes (without the fix: `absent actor creature:0`);
  - ci21 `pine-quest-verbs`: the story replays complete, 33,090 ticks in 72 segments (without the fix: `absent actor`);
  - `pine-quest-guides.test.ts`: 60,000 guide decisions agree (607 stands, 432 again, 520 fades, 570 cancels, 6
    dones); puffs 619 bursts, 20,156 shown sphere-frames, worst place 3.8e-6 m. The same numbers as on 0.1.138.

## The flip, after a release

Pine turns `QUEST_VIEWS_WIRED` back on once a released engine carries this (the Wave 3 cut, or any engine release
after it), on an sdk that installs that engine: then its ring-2 and ci21 journeys run with quest views on, and the
upload follows the same-engine rule. Its ci21 witness and ring-2 checkpoint baselines may need re-recording on that
build (the quest views change the product).
