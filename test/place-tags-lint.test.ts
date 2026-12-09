import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every engine source file, tests and fixtures left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' || name === 'dist' ? [] : sources(path);
    return /\.(?:ts|tsx|mjs)$/u.test(name) && !/\.test\.|\.proof\./u.test(name) ? [path] : [];
  });
}

describe('engine code names no place tag (HA8, G12: "a lint that engine code never compares a tag name")', () => {
  // Strike tags (`cover.exempt`, `feel.blow`) are the engine's own contact vocabulary, not place tags: this reads the
  // place index's questions only.
  it('asks the place index only with a tag a row named, never a string literal', () => {
    const asks = /\.(?:pointsTagged|volumesTagged|volumeAt|arcsTagged|rowsTagged|declares)\(\s*['"`]/u;
    const root = resolve(import.meta.dirname, '..');
    const found = sources(join(root, 'src')).flatMap(path => readFileSync(path, 'utf8').split('\n')
      .flatMap((line, at) => asks.test(line) ? [`${path.slice(root.length + 1)}:${at + 1}: ${line.trim()}`] : []));
    expect(found).toEqual([]);
  });
});
