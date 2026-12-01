# New plans get one file name

> Written by: Claude

repo-kit's sync brought in the plan name check. A new plan under
docs/plans(-<name>)/ at any depth must be named
`[0review-]<date>-<model>-<slug>-PLAN.md`, or the commit is refused,
because plan panels and meta's state script only list `-PLAN.md`
files. Existing plans are never judged. The sync's own `pnpm check`
stopped on engine's full-suite guard, so this commit came through the
normal hooks instead, with the plan gate test passing on its own (25/25).
