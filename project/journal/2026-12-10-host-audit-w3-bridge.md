# HOST-AUDIT Wave 3: the spawn `time` bridge

> Written by lane `w3-deletes` (Claude), 2026-12-10.

Format's push gate typechecks engine `origin/main` against the pushed format (`engine-typecheck.mjs`). The Wave 3
format branch (`plan/w3-format`) deletes a spawn row's `when.time`, and engine main still reads `when.time` by its
type, so the format branch can't be pushed until engine main stops naming that field.

This commit is the bridge. It reads the old `time` through a cast, so it behaves exactly as before on format 0.110 and
still typechecks once the field is gone. The OF29a test now declares `night: true` and `false`. Land it on engine main
before the format branch is pushed. Then `plan/w3-engine`'s HA15 commit deletes the clause outright, in the same
window as the 0.111 pin.
