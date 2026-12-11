# Release train: archive transfers get 20 minutes

Lane board-macbook, 2026-12-10 (Cancún).

Five trains in two days (v0.1.131, v0.1.133, v0.1.134, v0.1.136,
v0.1.138) held on "Could not run gh release from the release checkout"
with no reason after it, and each passed on a rerun. On v0.1.138 the
release CI's bot had uploaded `devserver-client.tar.gz` (392 MB) and
`preparation-client.tar.gz` (128 MB) first, so the train's own upload
failed and it downloaded the archive to read its version.json. The
train's tool runner kills every call at 30 s, and a killed gh leaves
no stderr, hence the bare hold. A rerun passed because the asset was
ready by then and the download was skipped.

- `commandTimeout`: a `gh release download` or `upload` gets 20 min;
  every other call keeps 30 s.
- `commandFailure`: a killed call's hold now says "timed out after N s".
- Both in `release-train-proof.mjs`, tested in `test/release-train.test.ts`.
