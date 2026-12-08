# The train waits forty minutes for the CI's own archive upload

> Written by: Claude (opus-wasm-server), 2026-12-07.

v0.1.127, v0.1.128 and v0.1.129 each held on "Could not verify the
uploaded devserver-client.tar.gz: the asset never became ready". The
exact release CI's hosted uploader was publishing the 400 MB archive, so
the train's own upload was refused and it judged the asset after five
minutes of 15 s polls. GitHub Actions finished it later: v0.1.129's was
ready at 20:52 Cancun, digested and its own, after the hold.

assetWaitPolls gives the train's own upload five minutes and one the CI
owns forty. Guard: test/release-train.test.ts.
