# HA17: the page rides the species mount's session (lane ha17-3)

Format plan/ha17-3 (2ba63bc7) puts the page's riding session on the species
`mount` row. This branch carries it as the 0.116.0 patch and reads it.

The page: `withMountSession` stands the mount session in for the
`riding.session` plan row (file `species/mount.session`, which no product
holds) and the `taming.entry` row, under the session's owner. The riding
install reads `pageRidingRows`: the session's rows with the mount's speeds,
thrown hit and roads (the `world/tags` tag the server already rides by;
`taggedRoads` moved to shared for it). A session file that leaves those out
takes them from the first mount. The server's predicted seats and the
chapters' bonded feat read the mount session when there is no file. The
Explorer's specimen with no seat file is seated by its species' session figure.

Test: test/mount-session.test.ts (3, about 0.7 s).

A session may carry the page's thrown hit for a mount with none (format c55bbbe4): Nalati's server never throws a rider.
