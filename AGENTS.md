# AGENTS.md

> Human-written section (Jake). Empty until Jake writes it; until then the agent section below holds the working rules.

<!-- agents-below: everything under this line is agent-written (Claude, Codex); agents never edit above it (J241) -->

## Agent-written

> Written by: Claude and Codex (agents). Jake gardens this; it may be purged or promoted above the line.

 - AGENTS.md: agents edit only below the marker, never above it (Jake, 2026-11-10); README.md stays humans-only unless Jake says otherwise
 - Every request for work from Jake -> src/scripts/.kit/ask-new.sh "<his words>", rules in docs/tasks/asks/README.md
 - Follow-up work is a row in a live plan, never a new ask.

Zone-generic code

 - No new zone noun (a shard's slug or name: pine, driftwood, nalati, nine-dragon, far-reach, sunscar, glowfen,
   brasscap ...) in code or comments, and no new kind, host, section, file family or field that exists for one zone
   (Jake, 2026-12-05, HOST-AUDIT grill).
 - A mechanic a second zone would want is a generic host named for the mechanic (mount, boss.arena, weather, stealth);
   one zone's quirk goes in that shard's own WASM. Contact, movers, physics, saves and authority stay engine
   primitives, never shard WASM.
 - What is already silly, and the plan that fixes it: meta `docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md`
   and `docs/plans-jake/support/host-audit/SILLY-LIST.md` (`~/projects/games/project-wildshard-meta`).
 - `src/scripts/zone-words-guard.mjs` (full lint) holds engine source, comments included, to a shrink-only count of zone
   names; after removing some, `node src/scripts/zone-words-guard.mjs --prune` lowers the baseline (HOST-AUDIT HA3).
 - The same guard holds tracked paths outside `project/` to a shrink-only list (`zone-words-guard.paths.json`, HA5):
   name a test or fixture for what it tests, never for the zone whose pin it loads.

Git hygiene

 - Small Commit early & often.
 - **Own hunks of a shared file (HOW-WE-BUILD WL17):** make a patch against HEAD containing only your hunks, then run
   `src/scripts/.kit/commit.sh --patch <patch-file> "<message with Assisted-by trailer>" -- <literal-files...>`.
   The existing command builds its private candidate, runs installed hooks (including commit-msg), commits only
   declared paths and preserves peer working bytes/stages. Do not hand-roll private indexes or commit-tree calls.
 - Every meaningful commit writes a journal into project/journal, the why & informal.

One way onto main (Jake, 2026-11-18; it replaced the one land per plan and the mode-2 land; MacBook)

 - **The rules on one capped page:** meta `docs/flow/RULES.md` (`~/projects/games/project-wildshard-meta`). This
   section holds only engine's commands; a rule that disagrees with the page is wrong here.

 - **Every row, plan row or one-line fix, reaches main the same way:** commit, rebase, the push gate (lint, types,
   related tests, about 74 s), push main, and move on to the next row. No plan-branch push, no full suite in the lane,
   no queue. Main's hosted `ci` runs the full suite once per tip.
 - **A plan:** one lane, one plan, one worktree: `node src/scripts/.kit/worktree.mjs new <slug>`, `cd .worktrees/<slug>`, commit
   each row there by pathspec, then `WS_LANE_NAME=<lane> node src/scripts/.kit/land.mjs`. Land rebases onto origin/main,
   commits regenerated boot stamps, pushes main through the ordinary pre-push (marker `WS_LAND_MAIN_PUSH=push:<sha>`),
   rebases and pushes again if it loses a race, and starts main-watch. The worktree stays for the next row; after the
   plan's last row run `land.mjs --done` to remove it. Don't commit while it runs.
 - **A one-line fix with no plan:** in the second clone `~/projects/games/wildshard/engine-quickfix` (Jake, 2026-11-13), never in
   `~/projects/games/wildshard/engine`, which stays clean for worktrees: `WS_LANE_NAME=<lane> node src/scripts/.kit/main-push.mjs
   -m "<subject>" -m "<body + Assisted-by>" <file>...`. It commits by pathspec, syncs main without a rebase or stash,
   pushes through the same pre-push and retries a race. On a conflict it uncommits your files and prints the `--onto`
   command that finishes it.
 - **The push gate** (`.githooks/run-checks.mjs`, split gate EV1/EV2): static checks plus the related Vitest files in a
   clean copy of the pushed commit (`src/scripts/push-gate-copy.mjs`), so other lanes' dirt neither refuses your push nor
   reaches the checks. Browser, timing and slow files run on main's hosted `ci`. A tag or release push keeps the full
   gate, except a release that only stamps the version and adds notes over a cut main's `ci` proved (meta FAST-RELEASE
   FR6): its branch `ci` reuses that run and runs the docs lane plus the release readers (`src/scripts/ci-selection.mjs`
   `RELEASE_READER_TESTS`), and its tag push reuses both runs (`src/scripts/release-gate.mjs`). If the gate regenerates a `*.generated.ts` your change feeds, it names the file: run `pnpm gen:inputs` and
   commit it with your change.
 - **A red main is fixed forward, never reverted (Jake, 2026-11-18):** main-watch writes `main green` or `MAIN RED <range>`
   naming the pushes, and messages each one's herdr pane. The push it names fixes it forward at once; nobody else stops.
   A cancelled run that a newer push replaced is `superseded`, never red. Sweep by hand: `node src/scripts/main-watch.mjs`.
   A red whose message reached no session is `main red UNCLAIMED`: the next `land.mjs` or `main-push.mjs` prints it and
   writes `<lane> CLAIM main red engine run <id>`, and that lane fixes it forward first (meta RETIRE-ODD-JOBS D1; the push still goes).
   A `main AMBER <sha> <file> <ms>/<budget>` receipt (Jake, 2026-11-12): green, but that file is over budget; fix it the same day.
 - **At most one full local run at a time**, for a release or to name a red: `pnpm test:fast`.
 - **A release fixes its own problems (Jake, 2026-11-30):** a held signing, stalled server or failed merge-back is fixed
   inside that release, which then resumes; a Sonnet release lane hands the red to the Opus session that started it. It
   is told in the receipt and commit bodies, never a meta plan row. Every release runs the standing checks in
   `docs/server-release.md` "Every release".
 - **The Mac mini lands the same way (Jake, 2026-11-18; meta FLOW-SIMPLE FS23):** `land.mjs` defaults to push mode on every
   machine; `--local` (the full local gate) is gone (FS23) and `--hosted` too (FS5).
 - **`test/pins/` changes (Jake, 2026-11-16)** reach main through `land.mjs` from a plan worktree or `main-push.mjs` from
   `engine-quickfix` (FS18), both through the push gate; the pre-push (`.githooks/pin-provenance.mjs`) refuses a hand
   `git push`. Escape hatch when truly stuck: `ALLOW_PIN_PUSH=1`, said in your receipt.
 - **Budgets (Jake, 2026-11-18; meta BUDGET-CAPS):** hard caps live in `budgets/caps.json`, each naming its decision (only Jake's
   word moves one); baselines live in `budgets/baselines.json`, written by `node src/scripts/budgets/cli.mjs`, never by hand.
   A pin lane runs `cli.mjs record --run <budgets.yml run id>` after its pin's first green main run and commits the file.
   An engine feature that grows a budget runs `cli.mjs declare <key> --why "<feature>"` in the same commit. `cli.mjs check
   <measures.json>` prints the table. A `main BUDGET regressed` receipt is a fix row for its pusher, never a red main.
 - **Local cross-repo proof on the mini (LOCAL-LINK, M1):** from repo-kit,
   `WS_LANE_NAME=<lane> node kit/cli/main.ts local init`, then `local link
   --consumer sharddev --production-live v0.1.2 --reason "<purpose>"` with
   the same lane environment reserves that consumer by receipt. Link the
   canonical main checkouts; repo-kit `docs/local-development.md` owns
   peer compatibility and restoration. Run the consumer's normal check.
   To try an engine or SDK worktree with zero waiting (Jake, 2026-11-19), add
   `--provider engine=<worktree>` (or `sdk=`) to that link: a plain
   symlink, no pack, package.json and the lock untouched; `local unlink
   --consumer <repo>` restores it. To test an unpublished built shard, run `node src/scripts/pins.ts install
   --from-dir <canonical-shard/built-product-directory>` here, then its
   cook/journey proof. Before main-push, restore the consumer with `local
   pinned --consumer sharddev --production-live v0.1.2` and restore engine
   products with `node src/scripts/pins.ts install`. Push/land/release refuse
   local shard provenance. After pushing, run `node src/scripts/shard-check.ts
   --baseline <full-pushed-sha> [--shards shard-dunes,...]`; HEAD is the
   candidate, all seven shards are the default, and both legs are bounded
   to twenty minutes. Keep its receipt and run URLs; a regression means
   fix forward on main. This check runs outside main-push's shared lock.
 - **Escape hatches (Jake, 2026-11-16):** a hook's `SKIP_*`/`ALLOW_*` variable may be used when a hook blocks legitimate work;
   name it and the reason in the receipt and commit body, and fix or report the hook.
 - The renderer and validation revisions are computed live from source; nothing stamps them into git (Jake, 2026-11-10; LS1).
 - Land output: `land HH:MM:SS <state> <detail>`; a stop is one `land STOP …` line that names its fix. Exit 0: landed or
   nothing to land; exit 1: stopped. Landings and stops append to `~/.cache/wildshard/lane-receipts.log`
   (`grep ' land '`).
 - **Land in the background (Jake, 2026-11-23):** run `land.mjs` or `main-push.mjs` in the background with output to
   `tmp/<lane>/land.log`. Never wrap it in `timeout`, pipe it into `head`, or commit while it lands: it stops its own
   push on SIGTERM or EPIPE.
 - **Phone jobs go through the queue (meta MINI-DEVEX MD1):** only the phone runner takes `iphone13.lock`. Run
   `route-bench`, `link-bench` and `bench.mjs` (`scripts/memory/iphone/`) without `--with-locks`; they submit and stream
   the log. Any other phone script: `node src/scripts/memory/iphone/phone-queue.mjs submit -- <script>`. Desktop runs take
   `desktop-gpu.lock`.
 - **A server speed-up is proven by the tick compare (ENGINE-BENCHMARKS EB16, D4):** profile, make the change in a scratch
   commit, run `bench.yml` on hosted macOS (`mode: compare`, `a` and `b` its parent, `b_patch` its `git diff | base64`),
   and keep the change only on a **faster** verdict with the owning tests green. Locally only `--smoke` sizes (`src/scripts/bench/tick.mjs` header). It is
   a tool, never a push gate.
 - Abandoned worktrees: `node src/scripts/.kit/worktree.mjs reap` (`--dry-run` first). It never touches an unlanded, dirty
   or busy one.

Never:

 - push main from a worktree by hand (`git push origin HEAD:main`): a worktree's commits reach main through `land.mjs`;
 - push a `plan/*` branch;
 - force main; `--force-with-lease` only on your own `plan/*` branch;
 - commit in the canonical checkout off main, or in someone else's worktree; remove a worktree by hand (`reap`).

Shared checkout

 - Many agents work here, git add only for new files, use git commit -- <filespec>
 - Never git add -A / . / -u, never git commit -a, never bare git commit.
 - Never stash, checkout, restore or delete what you didn't author.

Githooks

 - pnpm install will install the hooks.

Docs / Repo shape

 - docs/ is living: edit in place, keep it true. See docs/plans-jake for all the plans.
 - project/ is for history. See project/archive for the archives.
 - Code in ./src/ etc.
 - Top level directory is thin & lean.
 - Dev commands, layout, code rules in docs/dev.md
 - Scratch goes in ./tmp/<task>; delete it when done.

Code rules

 - In the test suite, No LLM, no claude, no herdr.
 - **No zone in a URL (Jake, 2026-11-25):** a page enters a zone by its tap, its tab's handoff or a record, never a `chunk` query
   param; a tool enters with `src/scripts/zone-entry.mjs` `enterZone` (`alone: true` when it measures one zone), and the
   chunk-param guard refuses a new one.
 - **Wire and save freeze (WIRE-STABILITY WR14, declared 2026-11-19; Jake, 2026-11-18):** a wire change is a lock diff
   (`@wildshard/wire` in shard-format: a new minor, `wire check`, then the engine pin); a save change is a `v`, a
   migration and a pin (`saves.lock.json`, `pnpm check:saves`). `check:wire` and `check:saves` run in the push gate
   and CI static; `test/contract-cross.test.ts` plays HEAD against `@wildshard/wire-released` (the last released minor).
 - Every Chromium launch passes `--use-mock-keychain` and `--password-store=basic` (else a macOS keychain dialog opens) and `--mute-audio` (Jake, 2026-11-13); spread `KEYCHAIN_ARGS` from `src/scripts/.kit/chromium-keychain.mjs`, which carries all three.

Agent tooling

 - Claude Code and Codex load the same tooling from one source (meta MULTI-AGENT-TOOLING): skills in `.agents/skills/`, hook scripts in `.agents/hooks/`, hooks declared once in `.agents/hooks.json` (this repo's own in `.agents/hooks.local.json`). `pnpm agents:sync` writes the rest; never edit `.claude/settings.json` hooks, `.codex/hooks.json` or `.claude/skills` by hand. repo-kit stamps it: `node ../repo-kit/scripts/agent-sync.mjs --from ../repo-kit`.
