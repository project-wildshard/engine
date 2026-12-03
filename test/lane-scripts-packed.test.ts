import { expect, test } from 'vitest';
// oxlint-disable-next-line import/no-nodejs-modules -- Read package.json's files list and the lane scripts' own sources.
import { existsSync, readFileSync, statSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Resolve each script's relative references and match npm's files globs.
import { dirname, matchesGlob, relative, resolve } from 'node:path';

// Meta DEV-TOOLS DT1a (D2): shard repos reach engine's machine-wide lanes through `wildshard lane browser|heavy`,
// which runs the installed engine's src/scripts/browser-lane.sh and heavy-lane.py. Engine 0.1.117's npm package
// left out the three test/fixtures files t1-runner.mjs loads, so every lane run from an installed engine died with
// ERR_MODULE_NOT_FOUND under the browser broker. This walks every file the two lane entries reach and asserts
// package.json "files" ships each one.

const ROOT = resolve(import.meta.dirname, '..');
const ENTRIES = ['src/scripts/browser-lane.sh', 'src/scripts/heavy-lane.py'];
const PATTERNS: readonly string[] = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).files;

/** npm's rule for package.json "files": a listed path ships its whole tree; a `!` pattern takes files back out. */
function shipped(file: string): boolean {
  const covers = (pattern: string): boolean => file === pattern || file.startsWith(`${pattern}/`) || matchesGlob(file, pattern);
  return PATTERNS.some(p => !p.startsWith('!') && covers(p)) && !PATTERNS.some(p => p.startsWith('!') && covers(p.slice(1)));
}

/** Files one script reads by a path relative to itself: JS imports and `new URL`, the shell's `$(dirname "$SELF")/x`,
 * Python's `with_name('x')` and same-folder `from x import`. */
function references(file: string): string[] {
  const text = readFileSync(resolve(ROOT, file), 'utf8');
  const here = dirname(resolve(ROOT, file));
  const found: string[] = [];
  const add = (path: string | undefined): void => { if (path !== undefined) found.push(relative(ROOT, resolve(here, path))); };
  if (/\.[cm]?[jt]s$/u.test(file)) {
    for (const [, path] of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/gu)) add(path);
    for (const [, path] of text.matchAll(/new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url/gu)) add(path);
  } else if (file.endsWith('.sh')) {
    for (const [, path] of text.matchAll(/\$\(dirname "\$(?:SELF|0)"\)\/([\w.-]+)/gu)) add(path);
  } else if (file.endsWith('.py')) {
    for (const [, path] of text.matchAll(/with_name\(\s*['"]([\w.-]+)['"]/gu)) add(path);
    for (const [, name] of text.matchAll(/^\s*from (\w+) import/gmu))
      if (existsSync(resolve(here, `${name}.py`))) add(`${name}.py`);
  }
  return found;
}

test('every file the lane entries reach ships in the npm package', () => {
  const seen = new Set<string>();
  const queue = [...ENTRIES];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (seen.has(file)) continue;
    seen.add(file);
    expect(existsSync(resolve(ROOT, file)), `${file} is referenced but missing`).toBe(true);
    if (statSync(resolve(ROOT, file)).isFile()) queue.push(...references(file));
    else seen.delete(file); // a folder (the shell's `$(dirname "$SELF")/..`) is a cwd, not a file read
  }
  expect(seen.size).toBeGreaterThan(10);
  expect([...seen].filter(file => !shipped(file))).toEqual([]);
});

test('the files matcher keeps npm\'s rules', () => {
  expect(shipped('src/scripts/browser-lane.sh')).toBe(true);
  expect(shipped('src/scripts/browser-lane.test.ts')).toBe(false);
  expect(shipped('test/fixtures/realGc.ts')).toBe(false);
});
