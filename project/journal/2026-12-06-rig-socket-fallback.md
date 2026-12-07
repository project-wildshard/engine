# 2026-12-06: the rig socket's fallback folder can be too deep

> Written by: Claude (opus-wasm-server)

- rig-ports.test.mjs failed in the local push gate on main 0a49cdda7,
  every run, from a `.worktrees/<lane>` checkout. It was not a port:
  both QA-shaped rigs failed `listen EINVAL` on their PGlite socket.
- rigSocketPath kept a long work folder's socket in the OS temp folder,
  but under Vitest that folder is `<checkout>/tmp/vitest/<pid>/<pid>`,
  so from a worktree the socket path ran to 117 bytes, past macOS's 103.
  The canonical checkout is shallower and fits, which is why main CI
  and the canonical gate stayed green.
- A temp folder that does not fit now gives way to
  `~/.cache/wildshard/rig-sockets` (made on demand); if even that does
  not fit, the rig says so instead of failing EINVAL.
- Guard: src/test/online-rig-options.test.mjs, a Vitest-deep temp
  folder falls back and a too-deep fallback refuses.
