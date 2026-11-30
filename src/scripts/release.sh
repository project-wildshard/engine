#!/usr/bin/env bash
# FS28 engine train: `release.sh vX.Y.Z --notes <file>` runs release-train.ts. The phases --prepare, --finish,
# --published and --merge-back go to repo-kit's release helper (../repo-kit/release.sh beside the primary checkout;
# WS_REPO_KIT_RELEASE names another), as docs/server-release.md documents them (meta odd jobs 11-30 row 10).
# After a merge-back, release-prune.mjs removes the release branches and worktrees it superseded (row 12) and
# npm-final.mjs proves npm latest names the tag that production go-live started publishing (row 11, QA 11-26 row 90).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
for arg in "$@"; do
  case "$arg" in
    --prepare|--finish|--published|--merge-back)
      if [ -n "${WS_REPO_KIT_RELEASE:-}" ]; then kit="$WS_REPO_KIT_RELEASE"
      else kit="$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")/../repo-kit/release.sh"; fi
      [ -x "$kit" ] || { echo "release: repo-kit's release helper is missing at $kit; set WS_REPO_KIT_RELEASE" >&2; exit 1; }
      [ "$arg" = --merge-back ] || exec "$kit" "$@"
      "$kit" "$@"
      node "$here/release-prune.mjs" "$1"
      exec node "$here/page-release/npm-final.mjs" "$1";;
  esac
done
exec node "$here/release-train.ts" "$@"
