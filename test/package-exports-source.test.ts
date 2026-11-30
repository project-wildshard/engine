// Meta BUG-FIX BF1: a Ring 3 receiver installs engine from Git (`github:project-wildshard/engine#<sha>`), and a Git archive holds
// only tracked files. shard-pine-hollow run 46453505299 installed a raw main commit, and its shard build failed to resolve
// `@wildshard/engine/game/boot/audio.generated`, which package.json exports but .gitignore drops (ee7286b79). Every exported
// path must be tracked, except the boot stamps: gen:inputs writes them (SHARD-COMPAT LS1/LS9), npm-artifact refuses an
// archive without them, and ring3-pack commits them onto the packed candidate `ring3/<sha>` the receivers install. Each
// shard's select-candidate refuses a commit whose tree lacks an exported path and names that packed commit. A new export
// of an untracked path fails here, naming it.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {BOOT_STAMPS} from '../src/scripts/boot-stamps.mjs';

/** Every file target in a package.json `exports` map, conditions included, without the leading `./`. */
function exportTargets(exports: unknown): string[] {
  if (typeof exports === 'string') return [exports.replace(/^\.\//u, '')];
  if (exports === null || typeof exports !== 'object') return [];
  return Object.values(exports).flatMap(exportTargets);
}

/** The targets no tracked file satisfies (a `*` target needs one tracked match), minus the paths a pack is known to add. */
function untrackedExports(targets: readonly string[], tracked: ReadonlySet<string>, packed: readonly string[]): string[] {
  const files = [...tracked];
  return targets.filter(target => {
    if (packed.includes(target)) return false;
    if (!target.includes('*')) return !tracked.has(target);
    const pattern = new RegExp(`^${target.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('.+')}$`, 'u');
    return !files.some(file => pattern.test(file));
  });
}

describe('every path engine exports is in a source checkout (BF1)', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {exports: unknown};
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8', maxBuffer: 256 * 1024 * 1024}).split('\0').filter(Boolean));

  it('is tracked by Git, or is a boot stamp the npm archive and the Ring 3 pack carry', () => {
    expect(untrackedExports(exportTargets(pkg.exports), tracked, BOOT_STAMPS)).toEqual([]);
  });

  it('names an exported path Git does not track', () => {
    const exports = {'.': './src/index.ts', './a': {types: './src/a.d.ts', default: './src/a.generated.ts'}, './s/*': './src/s/*.ts', './t/*': './src/t/*.ts'};
    const files = new Set(['src/index.ts', 'src/a.d.ts', 'src/s/one.ts']);
    expect(untrackedExports(exportTargets(exports), files, [])).toEqual(['src/a.generated.ts', 'src/t/*.ts']);
    expect(untrackedExports(exportTargets(exports), files, ['src/a.generated.ts'])).toEqual(['src/t/*.ts']);
  });

  it('keeps the boot stamps untracked build outputs', () => {
    for (const stamp of BOOT_STAMPS) expect(tracked.has(stamp), `${stamp} is a build output, never committed`).toBe(false);
  });
});
