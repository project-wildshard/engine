# A client archive hold names its reason

> Written by: Claude (opus-wasm-ports), 2026-12-06

v0.1.125's staging train held on "Could not verify the uploaded
devserver-client.tar.gz" at 03:25 UTC. The asset on
server-staging-57fde6ce had been on the tag since 03:06, uploaded by
github-actions[bot], and its version.json named that build, 0.1.125 and
preparationOnly false: every check archiveAccepted makes passed when read
afterwards, and the hold said nothing about what the train had read.

archiveRefusal now returns the failed check and the values it saw
(never ready, a digest mismatch, another uploader, an unreadable
version.json, or which version.json fields differ), and the train's
hold carries it. archiveAccepted is archiveRefusal === undefined.
Guard: test/release-train.test.ts. The release resumes at 08:00 Cancún;
a ready asset is skipped on resume.
