#!/usr/bin/env bash
# SessionStart brief, for Claude Code and Codex alike: a fast, read-only
# orientation printed into the session's context (wired from
# .agents/hooks.json; ported from rockhop). Never fails the session.
# Every repo carries the same bytes: the repo name is read at run time.
# Run by hand any time:
#   bash .agents/hooks/session-brief.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null)" || exit 0
cd "$root" || exit 0
# The clone's folder name, as the kit names repos; a plan worktree
# (.worktrees/<plan>) reports its canonical checkout's name.
common="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"
repo="$(basename "$(dirname "${common:-$root/.git}")")"


# The brief lands in every session's context, so it stays within 40
# lines (REPO-KIT K4, J273): 5 asks, 5 plans, 2 journal lines,
# 4 leftovers, 2 dirty paths and 1 commit. Cut sections name their limit.
# show TITLE MAX EMPTY BODY: a section header, then at most MAX lines of
# BODY, or EMPTY when BODY is empty.
show() {
  local n
  if [ -z "$4" ]; then printf -- '-- %s --\n  %s\n' "$1" "$3"; return; fi
  n="$(printf '%s\n' "$4" | wc -l | tr -d ' ')"
  if [ "$n" -gt "$2" ]; then printf -- '-- %s, first %s of %s --\n' "$1" "$2" "$n"; else printf -- '-- %s --\n' "$1"; fi
  printf '%s\n' "$4" | head -n "$2"
}

echo "== $repo session brief (.agents/hooks/session-brief.sh) =="
if [ "$(git config core.hooksPath 2>/dev/null)" != ".githooks" ]; then
  echo "!! git hooks are OFF in this clone. Run: git config core.hooksPath .githooks"
fi

# The last 10 decisions (meta MINI-FLOW MF2, J380: "we need caps like last 10 decisions"), 11 lines on top of
# J273's 40. Read from the meta checkout beside this clone (~/projects/games/project-wildshard-meta), so their
# format lives in meta's scripts/brief-decisions.sh and never needs an engine land. No meta there, no lines.
meta="${WS_META_DIR:-$(dirname "${common:-$root/.git}")/../../project-wildshard-meta}"
if [ -f "$meta/scripts/brief-decisions.sh" ]; then
  bash "$meta/scripts/brief-decisions.sh" 2>/dev/null | head -11
fi
# Peers come from herdr-core (hc); this session is $HC_TERMINAL_ID, left out.
if [ -z "${HC_TERMINAL_ID:-}" ]; then
  show "other agents in this repo (hc)" 3 "(not running inside hc)" ""
else
  peers="$(bash "$here/peers.sh" "" | while IFS="$(printf '\t')" read -r terminal status goal where; do
    [ "$goal" = "-" ] && goal="(no goal set)"
    echo "  $terminal  $status  $goal  [$where]"
  done)"  # "": the canonical checkout
  show "other agents in this repo (hc)" 3 "(none: you're the only agent here)" "$peers"
  [ -n "$peers" ] && echo "  They share this checkout and its index: commit only your own paths."
fi

# The kit's scripts sit in src/scripts/.kit/ (the lean layout, D31) or, in a
# repo not yet moved, kit/scripts/ or scripts/: the first that has the file.
# One copy of this hook serves both layouts byte for byte.
kit_script() {
  for dir in src/scripts/.kit kit/scripts scripts; do
    [ -f "$dir/$1" ] && { printf '%s/%s' "$dir" "$1"; return 0; }
  done
  return 1
}

if asks_mjs="$(kit_script asks.mjs)"; then
  asks="$(node "$asks_mjs" brief 2>/dev/null || echo "  ($asks_mjs brief failed: read docs/tasks/asks/ directly)")"
else
  asks="  (no ask tooling)"
fi
show "asks still open (docs/tasks/asks/: receipts; the queue is docs/plans-<you>/)" 5 "(none)" "$asks"

# -- live plans --
plans=""
for plan in docs/plans/*.md docs/plans-*/*.md; do
  [ -f "$plan" ] || continue
  case "$(basename "$plan")" in README.md|STATE.md) continue ;; esac
  # The plan's State line (K2: draft, ready for review, draft parked,
  # in progress, held, done), plain, bold or quoted; a plan from before
  # K2 shows its old Status line instead.
  state="$(grep -m1 -E '^(> *)?(\*\*)?State:' "$plan" || grep -m1 -E '^(> *)?(\*\*)?Status:' "$plan")"
  state="$(printf '%s' "$state" | sed -E 's/^> *//; s/\*\*//g' | cut -c1-110)"
  plans+="  $plan${state:+  ($state)}"$'\n'
done
show "live plans (docs/plans-<name>/)" 5 "(none)" "${plans%$'\n'}"

# -- latest journal --
# The journal file the newest commit touched (per-topic names don't sort
# by recency; 2026-11-04.md sorts after every 2026-11-04-<topic>.md).
latest="$(git log -1 --format= --name-only --diff-filter=AM -- 'project/journal/[0-9]*.md' 2>/dev/null | head -1)"
# Journal names are dated (YYYY-MM-DD[-topic].md): ls -t is safe here.
# shellcheck disable=SC2012
[ -n "$latest" ] && [ -f "$latest" ] || latest="$(ls -t project/journal/[0-9]*.md 2>/dev/null | head -1)"
if [ -n "$latest" ]; then
  echo "-- latest journal: $latest (last lines) --"
  tail -2 "$latest" | sed 's/^/    /'
else
  show "latest journal" 2 "(none)" ""
fi

# A repo with the plan-worktree tool (worktree.mjs; engine since
# J240, the rest at WORKTREE-LAND-STANDARD WL4) also allows
# .worktrees/<slug> on plan/<slug>; any other repo stays main only.
release_wt='/\.worktrees/release-(dryrun-)?v[0-9]+\.[0-9]+\.[0-9]+ +[0-9a-f]+ \[release/'
plan_wt="/\\.worktrees/[a-z0-9][a-z0-9._-]* +[0-9a-f]+ \\[plan/|$release_wt"
release_branch='^branch release/(dryrun-)?v[0-9]+\.[0-9]+\.[0-9]+$'
plan_branch="^branch plan/[a-z0-9][a-z0-9._-]*$|$release_branch"
release_remote='^remote [^/]+/release/(dryrun-)?v[0-9]+\.[0-9]+\.[0-9]+$'
plan_remote="^remote [^/]+/plan/[a-z0-9][a-z0-9._-]*$|$release_remote"
if kit_script worktree.mjs >/dev/null; then
  echo "-- main only, plus plan worktrees: .worktrees/<slug> on plan/<slug> (D27, J221, J240) --"
  wts="$(git worktree list 2>/dev/null | tail -n +2 | grep -E "$plan_wt" | sed -E 's#^.*/(\.worktrees/[^ ]+) .*#\1#' || true)"
  if [ -n "$wts" ]; then
    echo "  plan worktrees ($(printf '%s\n' "$wts" | wc -l | tr -d ' ')): $(printf '%s\n' "$wts" | tr '\n' ' ')" | cut -c1-150
  fi
else
  echo "-- main only: no branches, no worktrees (D27) --"
  plan_wt="$release_wt"; plan_branch="$release_branch"; plan_remote="$release_remote"
fi
strays="$(
  git worktree list 2>/dev/null | tail -n +2 | grep -vE "$plan_wt" | sed 's/^/worktree /'
  git for-each-ref --format='branch %(refname:short)' refs/heads 2>/dev/null | grep -vx 'branch main' | grep -vE "$plan_branch"
  git for-each-ref --format='remote %(refname:short)' refs/remotes 2>/dev/null | grep -vxE 'remote [^/]+(/HEAD|/main)?' | grep -vE "$plan_remote"
)"
if [ -n "$strays" ]; then
  printf '%s\n' "$strays" | head -3 | sed 's/^/  !! /'
  echo "  !! Not main-only ($(printf '%s\n' "$strays" | wc -l | tr -d ' ') in all): land work on main (git cherry main <branch>), remove the worktree, ask Jake to delete the branch."
else
  echo "  (clean: main only)"
fi

# -- ./tmp (REPO-DISK DK7) --
# One line: size, folders, folders over 3 days, folders without an
# .owner (scratch-dir.mjs writes it, DK3); a warning over 30 GiB. The
# size comes from tmp/.disk-line, which lib/tmp-measure.sh refreshes in
# the background once it is an hour old (du takes seconds on a big
# ./tmp; the brief must not). WS_TMP_MEASURE=sync measures inline.
folders=0; unowned=0; entries=0
for entry in tmp/*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  entries=$((entries + 1))
  [ -d "$entry" ] && [ ! -L "$entry" ] || continue
  folders=$((folders + 1))
  [ -e "$entry/.owner" ] || unowned=$((unowned + 1))
done
if [ "$entries" = 0 ]; then
  echo "-- ./tmp is empty --"
else
  # tmp/.disk-line: "<KiB> <folders over 3 days> <epoch seconds>". No
  # leading zeros, so bash never reads a field as octal.
  measured() {
    local n='^(0|[1-9][0-9]*)$'
    kib=""; stale=""; at=""
    read -r kib stale at 2>/dev/null < tmp/.disk-line
    [[ "$kib" =~ $n && "$stale" =~ $n && "$at" =~ $n ]]
  }
  if [ "${WS_TMP_MEASURE:-}" = sync ]; then
    bash "$here/lib/tmp-measure.sh" "$root"
  elif ! measured || [ -z "$(find tmp/.disk-line -mmin -60 2>/dev/null)" ]; then
    # A lock left by a killed walk frees itself after 30 minutes.
    find tmp/.disk-line.lock -maxdepth 0 -mmin +30 -exec rmdir {} \; 2>/dev/null
    if mkdir tmp/.disk-line.lock 2>/dev/null; then
      nohup nice bash "$here/lib/tmp-measure.sh" "$root" locked </dev/null >/dev/null 2>&1 &
    fi
  fi
  if measured; then
    # The folder counts are live; the size and the age count are from the
    # measurement, so an age count over today's folders is capped.
    [ "$stale" -gt "$folders" ] && stale="$folders"
    gib="$(awk -v k="$kib" 'BEGIN { printf "%.1f", k / 1048576 }')"
    warn=""
    [ "$kib" -gt 31457280 ] && warn=" !! over 30 GiB: delete your finished folders, keep only logs and JSON (REPO-DISK DK5)"
    echo "-- ./tmp is $gib GiB in $folders folders; $stale over 3 days; $unowned without an owner (size and age measured $(( ($(date +%s) - at) / 60 )) min ago) --$warn"
  else
    echo "-- ./tmp has $folders folders; $unowned without an owner; size measuring now, the next session shows it --"
  fi
fi

# -- J358 leftovers (report-only; a human audit decides removal) --
if leftovers_mjs="$(kit_script leftovers-report.mjs)"; then
  show "left lying around (manual audit only)" 4 "  (leftovers report unavailable)" "$(node "$leftovers_mjs" 2>/dev/null)"
fi

show "uncommitted in this checkout (may be another agent's: don't sweep it)" 2 "(clean)" "$(git status --short 2>/dev/null | sed 's/^/  /')"
show "recent commits" 1 "(none)" "$(git log --oneline -1 2>/dev/null | sed 's/^/  /')"
echo "Commit by pathspec (git commit -m ... -- paths) with a journal entry; hooks enforce the rest. Rules: docs/dev.md."
exit 0
