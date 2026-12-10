# HA16: a view owner judges its command records; the guide lends

Two engine pieces for moving Driftwood's flocks into its own view
module. Neither needs a new format, so they land before the format pin
that carries view sounds (shard-format 0.104.0).

- `ViewLane` takes an owner's `admits(op, target, operands)` and calls
  it inside `validate`. If it refuses a record, the whole frame is
  refused before anything lands, the same as an undeclared id. View
  sounds use this hook: the cue index, the gain bound and the
  placement rule are owner rules, not lane rules.
- The quest page's place guide used to fly the ambient flock that
  `quest.world` names. When no flock is named, it now lends the guide's
  requests, x and z to the scope's view programs, under the guide's
  system id. The island's module counts requests and flies the V
  itself. A zone that still names its flock behaves as before.

The sound reader (viewProgram, the client's `app.audio.cue` port) and
the flock stage tints wait in the worktree for engine to pin the
format.
