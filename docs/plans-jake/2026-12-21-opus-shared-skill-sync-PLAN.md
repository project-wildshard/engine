# Bring engine's shared skills up to date

> **State:** in progress, 2026-12-21. SS1 waits on repo-kit's skill
> commit; SS2 and SS3 are open. No owner: any session may take a row.

> Written by: Claude (prompt-audit).

Jake ran a prompt audit and answered every proposed fix on 2026-12-21
(ask A22). Engine's own files landed in a0a12a608. The skills shared
through repo-kit are being fixed there by repo-kit's own prompt-audit
session. They were still uncommitted when this was written, so
engine's copies are out of date: `write-plan` teaches a plan filename
the pre-commit refuses, and `look-loop` calls `scripts/...` paths that
moved to `src/scripts/`.

| Row | Work | Done when | State |
|---|---|---|---|
| SS1 | Sync shared skills from repo-kit | Parity green on main | open |
| SS2 | Raise the agent-browser pin | dotfiles pins the latest | open |
| SS3 | Ask check knows docs/plans-<you> | An ask folds into a dated plan | open |

SS1: once repo-kit's main has the skill commit, run
`node <repo-kit>/scripts/agent-sync.mjs --from <repo-kit>` in a plan
worktree (`<repo-kit>` is `~/projects/games/wildshard/repo-kit`) and
land it. Check that these arrived: the
`<YYYY-MM-DD>-<model>-<slug>-PLAN.md` name in `write-plan`,
`src/scripts/` in `look-loop`, "the push gate" in `prepare-to-exit`,
pushing and worktrees deferring to `AGENTS.md` in `prepare-to-exit` and
`plan-overview`, and no "at E7" in `codebase-design`. Remove
`.agents/skills/grill-me` and its `.claude/skills` link if the sync
leaves them: Jake wants grilling only from his user-level skills.
Done when `pnpm check:parity` is green on main.

SS2: in `~/projects/dotfiles`, `agent-browser/version` says 0.37.1
while 0.45.0 is installed and 0.45.1 is the latest (Jake, 2026-12-21:
"Update from upstream"). Raise the pin before anyone reruns
`agent-browser/install.sh`, which would otherwise install 0.37.1.
repo-kit's prompt-audit session has uncommitted edits to the skill and
README there; check its commit first.

SS3: `src/scripts/.kit/asks.mjs` (repo-kit owns it) looks for a "folded
into" target only in `docs/plans/` and only when the name starts with a
letter, so no ask can fold into `docs/plans-jake/2026-...-PLAN.md`. Fix
it in repo-kit with a test, then sync.
