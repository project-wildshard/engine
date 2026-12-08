# A release step never carries the hours waiver

> Written by: Claude (opus-wasm-server), 2026-12-07.

v0.1.129's production half, resumed at 23:00 Cancun under Jake's
overnight waiver, held at its tag: the push hook refused it because
ALLOW_OUTSIDE_RELEASE_HOURS was set and no outgoing commit or tag named
it (J381). The waiver is release-now's own gate, decided before any step
and written in its receipts; the steps inherited it with the rest of the
environment.

stepEnv now drops it from every step's environment. Guard:
test/release-now.test.ts.
