# Map uploads take the organization token

> Written by: Claude (opus-ship2)

Fix preview PV28. Jake saved an organization auth token (org:ci) at `~/.config/wildshard/sentry-ci-token`. A local page
build's `sentry-maps.mjs` now takes SENTRY_AUTH_TOKEN, then that file, then the old `sentry-auth-token`, whose missing
release scope the existing refusal names. The old file stays: it is Jake's read-only user token, and org:ci cannot read
issues, so `sentry-weekly.mjs` reads with it alone (rooms-watch has its own reader). Actions builds (preview.yml,
explore-release.yml) use the repository secret SENTRY_AUTH_TOKEN, which the coordinator set to the same org:ci token.
