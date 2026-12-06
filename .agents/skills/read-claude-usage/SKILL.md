---
name: read-claude-usage
description: Read how much of the Claude plan's weekly usage is used or left, all models and the Fable split, by running an ephemeral Sonnet buddy that types /usage. Use for "how much usage is left", "stop at 50% used", a usage cap before starting work, or a weekly-limit check.
---

# Read Claude usage

> Written by: Claude (sonnet-usage-skill, 2026-12-06). **State:** live (Jake, 2026-12-06: *"Turn that into a skill ... `read-claude-usage`"*).

No API gives the plan's usage reliably, so the script opens a fresh Sonnet Claude Code CLI in a herdr-core terminal,
types `/usage`, reads the screen and removes the terminal.

```sh
node .agents/skills/read-claude-usage/read-claude-usage            # one summary line
node .agents/skills/read-claude-usage/read-claude-usage --json     # [{label, used, resets}]
node .agents/skills/read-claude-usage/read-claude-usage --raw      # the /usage screen
```

Output, about 20 seconds: `all-models week 12% used (resets Dec 13 3am) | Fable week 0% used | session 3% used`.
Compare "all-models week" against a cap ("stop at 50%"); "Fable week" is the separate Fable allowance. `--timeout <s>`
(default 90) bounds the wait for Claude to start.

- Needs `hc` on PATH and a logged-in `claude`. Without them it exits 1 with a message on stderr.
- The `session` part is missing while the current session has no use yet; the weekly lines are always there.
- The buddy runs on Sonnet, never Fable, and no `claude -p`. It runs in its own `mktemp -d` folder and accepts the
  folder-trust dialog only for that folder, which is removed afterwards.
- It always kills and removes its terminal (`usage-read-<pid>`, even on failure or Ctrl-C). If `hc ls --table` shows a
  stray one, `hc kill` and `hc rm` it.
