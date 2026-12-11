# HOST-AUDIT Wave 3: the spawn `time` bridge

> Written by lane `w3-deletes` (Claude), 2026-12-10.

Format's push gate typechecks engine `origin/main` against the pushed format (`engine-typecheck.mjs`). The Wave 3
format branch (`plan/w3-format`) deletes a spawn row's `when.time`, and engine main still reads `when.time` by its
type, so the format branch can't be pushed until engine main stops naming that field.

This commit is the bridge. It reads the old `time` through a cast, so it behaves exactly as before on format 0.110 and
still typechecks once the field is gone. The OF29a test now declares `night: true` and `false`. Land it on engine main
before the format branch is pushed. Then `plan/w3-engine`'s HA15 commit deletes the clause outright, in the same
window as the 0.111 pin.

## The shelter host bridge (HA9)

Same trick, second field. Format `plan/w3-format-shelter` drops the native assembly's `population.shelter` host row, and
engine main named it three times by the format's type: the population family's push (`nativeAssembly.ts`), the host's
`case` (`nativeAssemblyHosts.ts`) and the old r10 plan literal in `native-assembly-population-section.test.ts`. All three
now name it through a cast, so engine main typechecks against both formats and the format branch can push.

It plays exactly as before. That matters more than it looks: no production head ships `actors/shelter.json` any more
(Pine's head is r25, on its camps), but the engine's own Pine pin is still r21, which ships the file and declares no
camps, so the family still stands the old herd shelter there. The four shelter tests pass on format 0.110, including the
r10 plan run tick for tick against the family. The real delete (host, `population/shelter.ts`, its tests) rides
`plan/w3-engine` with the Wave 3 pin, once the pin is past r21. On the 0.111 format that r10 plan leg is refused by name,
which is the point (HD6).

## Red main, fixed forward (J249)

e0cc4fa04 turned main's `ci` red in `host-register-feed`: the ruler said Driftwood, Nalati and Pine now reach
`population/shelter.ts`. Nothing new ran. The host-ruler roots a host's module only through a string-literal `case`
in the one `switch (row.host)` of `prepareAssemblyFeature`. My bridge read the shelter in an `if` above the switch,
so its import fell into the shared part every native-assembly product reaches. The fix puts the case back in the
switch. The function widens its row to `NativeAssemblyFeature | LegacyShelterRow`, so the literal typechecks on the
Wave 3 format too, and the exhaustiveness disable goes. The split gate's related tests never ran the feed test; only
main's full suite did. Next time a dispatcher edit like this needs the feed test run by hand.
