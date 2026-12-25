# A demo beside the game (12-24, rust-engine-test, A23)

Jake wants the demo of the other engine on the VPS, under a name of its
own: rust-engine-test.wildshard.io. The box's rule stays: public doors go
through Caddy, and only a signed release's harden changes the box.

Why it looks as it does:

- The rooms' certificate was once copied by hand with Jake's password. Jake
  is away, so this one needs none: root makes the key and a public request,
  a lane has Cloudflare sign it, and root takes the answer only if it fits
  the key, names that one host and comes from the pinned Origin CA. It
  reads the file as the agents' user, never as root (Codex J206).
- Without the certificate the Caddyfile is byte for byte the old one, so
  the first harden restarts nothing. The second adds one site and restarts
  Caddy once.
- A failure in the demo's step is a warning. The rooms never wait for it.
- `log_skip` is there on purpose: leaving the `log` block out is not a
  promise that nothing is logged.
- systemd is given `/usr/bin/env` and `/usr/bin/test`, not the release's
  own path, so only the service's own user opens what the agents put there.
  Its port is the only one it may bind, or it could take a room's port
  while that server restarts.

Known and left: the service may still talk to other loopback ports, as any
local account can. Caddy packs the page's files in the same process
that carries the rooms' sockets.
