#!/usr/bin/env bash
# FS28 engine train: `release.sh vX.Y.Z --notes <file>` runs release-train.ts. The phases --prepare, --finish,
# --published and --merge-back go to repo-kit's release helper (../repo-kit/release.sh beside the primary checkout;
# WS_REPO_KIT_RELEASE names another), as docs/server-release.md documents them (meta odd jobs 11-30 row 10).
# After a merge-back, release-prune.mjs removes the release branches and worktrees it superseded (row 12) and
# npm-final.mjs starts, detached, the check that npm latest names the tag production go-live started publishing (row 11,
# QA 11-26 row 90): the release is done at the merge, and the check writes its own DONE or RED receipt (FER37).
# One release at a time (meta RETIRE-ODD-JOBS OJ5, D1): a run takes release-lock.mjs's lock under this shell's pid
# and its children pass through WS_RELEASE_LOCK_PID; a second release refuses while the first lives. A dry run takes no
# lock. A run that holds the lock drops it when it ends, however it ends (EXIT trap): v0.1.124's done release left its
# lock behind and meta's brief kept naming it (2026-12-06). So a locked run waits on each phase instead of exec'ing it,
# and passes a stop on to that phase. A nested run leaves its parent's lock; a lock whose process is gone is still stale.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
locked=""
# run CMD...: exec it when this run holds no lock; else run it, pass TERM/INT/HUP on, and exit with its status.
run() {
  [ -n "$locked" ] || exec "$@"
  "$@" 0<&0 &
  local child=$! status=0
  trap 'kill -TERM "$child" 2>/dev/null || true' TERM INT HUP
  while kill -0 "$child" 2>/dev/null; do
    status=0; wait "$child" || status=$?
  done
  exit "$status"
}
# Meta LEAN-RELEASE LR6 (D2): one-command rollback to the previous release; it takes release.lock itself.
[ "${1:-}" = --rollback ] && exec node "$here/release-rollback.mjs" "$@"
case " $* " in *" --dry-run "*) ;; *)
  if [[ "${1:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    node "$here/release-lock.mjs" take "$1" --pid "$$"
    locked=1
    trap 'node "$here/release-lock.mjs" drop --pid "$$" || true' EXIT
    export WS_RELEASE_LOCK_PID="${WS_RELEASE_LOCK_PID:-$$}"
    # Meta LEAN-RELEASE LR4 (D5): this run's commits skip the agent-only hooks, which check the lock too (releaseBot).
    export WS_RELEASE_BOT=1
  fi;;
esac
for arg in "$@"; do
  case "$arg" in
    --production)
      # FER9, FER10: the production half, one resumable command for the timer and the hand path alike (its ledger and
      # clone live in ~/.cache/wildshard/plan-artifacts/release-qa/production-<tag>/); it ends with the merge-back.
      run node "$here/release-production.mjs" "$@";;
    --prepare|--finish|--published|--merge-back)
      if [ -n "${WS_REPO_KIT_RELEASE:-}" ]; then kit="$WS_REPO_KIT_RELEASE"
      else kit="$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")/../repo-kit/release.sh"; fi
      [ -x "$kit" ] || { echo "release: repo-kit's release helper is missing at $kit; set WS_REPO_KIT_RELEASE" >&2; exit 1; }
      # FER1, FER10: --published waits on npm, which only production go-live starts, and --merge-back finishes a release
      # whose rooms already moved: both refuse until production's page names the tag's build. ALLOW_PAGE_BEHIND=1 (J381).
      case "$arg" in --published|--merge-back)
        if [ "${ALLOW_PAGE_BEHIND:-}" != 1 ]; then node "$here/published-guard.mjs" "$1" "--step=${arg#--}" || exit 1; fi;;
      esac
      # Every phase but --merge-back ends in the kit: run never returns (it execs, or exits with the kit's status).
      [ "$arg" = --merge-back ] || run "$kit" "$@"
      # --merge-back alone gets here: the kit, then the prune, npm latest and the Ship nudge below.
      "$kit" "$@"
      node "$here/release-prune.mjs" "$1"
      node "$here/page-release/npm-final.mjs" "$1" --detach
      # The Ship nudge (meta RETIRE-ODD-JOBS OJ7, D1): each building plan whose open Ship row this release now carries
      # hears it in its live session. A nudge that fails never fails the release.
      meta="${WS_META_ROOT:-$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")/../../project-wildshard-meta}"
      if [ -f "$meta/scripts/ship-nudge.mjs" ]; then
        node "$meta/scripts/ship-nudge.mjs" --release "$1" --send || echo "release: the Ship nudge failed; meta's brief still lists the plans" >&2
      fi
      exit 0;;
  esac
done
run node "$here/release-train.ts" "$@"
