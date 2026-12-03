# 2026-12-03: check:paths trusts only git (meta DEV-TOOLS DT2f)

- DT2d passed on one Mac and turned main red on a clean checkout (run
  47055592018): five storage pins named by `storage-policy.json` and
  `push_input_cache.py` sat in this clone's `.git/info/exclude` and on disk.
- A path is now present only when git tracks it (a file, or a folder
  holding tracked files); installs outside the checkout or under
  `node_modules` are still read from disk. Only a committed `.gitignore`
  makes a missing path a build output, never `info/exclude` or a global
  excludes file. With 4d75b8def's allowances removed, the five pins now
  go red on this Mac too.
- `test/path-hygiene.test.ts` plants an untracked file and a clone-only
  exclude in a git fixture and expects a red.
