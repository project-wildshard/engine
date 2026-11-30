# Release timer: the page signing key

The release timer's production page step ran with no E7_RELEASE_SIGNING_KEY, so its first live run would have held
at the production build. The step now reads the key from the env or the Mac's key file, and a test proves it. Found
by the board lane reviewing meta's PROD-RELEASE-TRAIN draft against the timer (meta RETIRE-ODD-JOBS OJ6).
