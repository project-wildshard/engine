# Every engine export is in a source checkout

- Meta BUG-FIX BF1. shard-pine-hollow run 46453505299 installed engine
  `facfe5e9f` straight from Git and its shard build could not resolve
  `@wildshard/engine/game/boot/audio.generated`: package.json exports the
  three boot stamps, and .gitignore drops them since ee7286b79.
- The nightly never hit it: ring-3 sends the packed `ring3/<sha>` commit,
  which carries npm's build outputs. A hand dispatch with a raw main
  commit did.
- `test/package-exports-source.test.ts` fails on any exported path Git
  does not track, except the three boot stamps, which npm-artifact and
  ring3-pack guarantee. The shards' select-candidate now refuses a raw
  commit whose tree lacks an export and names its packed commit.
