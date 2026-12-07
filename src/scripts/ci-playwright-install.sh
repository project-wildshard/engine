#!/usr/bin/env bash
# Every hosted Playwright browser install: `playwright install --with-deps <args>`, and when that fails (its apt-get
# half: on 2026-11-11 from ~09:20 Cancún the runners could not resolve *.archive.ubuntu.com or security.ubuntu.com),
# the same install without --with-deps and a warning. The runner image already carries most of Chromium's system
# libraries; if the browser really can't launch without them, the tests that need it still fail on their own.
# A slow mirror is a failure too: on 2026-12-07, after a GitHub Actions outage, the Ubuntu mirror served 35 MB at
# 99 kB/s, the --with-deps half took 6 minutes and explore-e2e ran out of its 10 (run 47905707773). So the --with-deps
# half gets WS_PLAYWRIGHT_DEPS_SECONDS (default 120; it normally takes under 20 s), then the same fallback.
#   bash src/scripts/ci-playwright-install.sh --no-shell chromium
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
limit="${WS_PLAYWRIGHT_DEPS_SECONDS:-120}"
# Job control gives each background job its own process group, so the watchdog stops the install and its children.
set -m
pnpm exec playwright install --with-deps "$@" &
install=$!
( sleep "$limit"; kill -TERM -- "-$install" 2>/dev/null ) &
watchdog=$!
if wait "$install"; then kill -- "-$watchdog" 2>/dev/null; exit 0; fi
kill -- "-$watchdog" 2>/dev/null
set +m
echo "::warning title=playwright install::'playwright install --with-deps $*' failed or passed ${limit} s (system packages); installing the browser without --with-deps"
exec pnpm exec playwright install "$@"
