# A finished release drops its lock

> Written by: Claude

- 12-06 (lane opus-wasm-ports): v0.1.124 finished at 23:16Z, but
  `~/.cache/wildshard/release.lock` still named it hours later, and
  meta's brief said "release v0.1.124 running". Nothing ever removed the
  lock: `release.sh` takes it under its shell pid and then `exec`s into
  its phase, so no exit trap could run. The design only counted on the
  pid dying, so a live or reused pid made a done release look running.
  Repo-kit 80542c2, the `--finish` exit change, played no part:
  `release-branch.mjs` never touches the lock.
- `release-lock.mjs drop --pid <pid>` (`dropLock`) removes the lock only
  when that pid holds it, and puts back a lock taken over in between.
  `dropOnExit()` runs it from `release-now` and `release-rollback` on
  every exit.
- A locked `release.sh` run now waits on its phase instead of `exec`ing
  into it. It passes TERM, INT and HUP on to the phase, exits with the
  phase's status, and drops its own lock on EXIT. A nested run under a
  parent's live lock leaves that lock in place, and a dry run still
  `exec`s with no lock.
- Guard: `test/release-sh.test.ts`. A finished or failed run leaves no
  lock, the lock holds the shell's pid while the phase runs, a parent's
  lock survives a nested run, a stop reaches the phase and the lock
  drops, and `dropLock` removes only its own pid's lock.
