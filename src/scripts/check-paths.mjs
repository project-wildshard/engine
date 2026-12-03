#!/usr/bin/env node
// E357 F1: reject stale tooling paths and import.meta.glob patterns before a move can make a check vacuous.
// Run from the repository root; tests run this same CLI from a small temporary tree.
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import { checkShards } from './check-shards.mjs';
import { formatLockFailures } from './format-lock.mjs';
import { onDisk } from './format-package.mjs';
import { checkGeneratedSourceTree } from './generated-source.mjs';

const ROOT = process.cwd();
const failures = new Set();
for (const failure of checkGeneratedSourceTree(ROOT)) failures.add(failure);
/** @param {string} path */
const readTree = path => (existsSync(resolve(ROOT, path)) ? readFileSync(resolve(ROOT, path), 'utf8') : undefined);
for (const failure of formatLockFailures(readTree, globSync('.github/workflows/*.yml', { cwd: ROOT }))) failures.add(failure);
const allowFile = 'src/scripts/check-paths.allow.json';
const allow = existsSync(resolve(ROOT, allowFile)) ? JSON.parse(readFileSync(resolve(ROOT, allowFile), 'utf8')) : [];
const allowed = new Set();
if (!Array.isArray(allow)) failures.add(`${allowFile}: expected an array`);
else for (const entry of allow) {
  if (typeof entry?.path !== 'string' || typeof entry.file !== 'string' || typeof entry.why !== 'string' || !entry.why.trim()) {
    failures.add(`${allowFile}: every entry needs path, file and a non-empty why`);
    continue;
  }
  const at = resolve(ROOT, entry.file);
  if (!existsSync(at) || !readFileSync(at, 'utf8').includes(entry.path)) failures.add(`${allowFile}: stale allowance ${entry.file}: ${entry.path}`);
  allowed.add(`${entry.file}\0${entry.path}`);
}

// DT2d: a repo-relative path is one whose first folder is a top-level folder of this repo, today's (read from the tree)
// or one the lean move removed (`scripts`, `kit`, `patches`), so a call to a script that never moved is caught. Scratch,
// outputs and installs (tmp, out, dist, node_modules) are written or installed, never judged, and `.claude` and `.codex`
// also name the home folders tools read. Only src/ and test/ take a `./` prefix: `./budgets/x.mjs` is a module-relative
// import. A path with a space is a message, and a missing path .gitignore covers is a build output.
const UNJUDGED = new Set(['.git', '.worktrees', 'node_modules', 'tmp', 'out', 'dist', 'dist-content', 'coverage', '.claude', '.codex']);
const ONCE_TOP = ['scripts', 'kit', 'patches'];
const TOP = [...new Set([...ONCE_TOP, ...readdirSync(ROOT, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !UNJUDGED.has(entry.name)).map((entry) => entry.name)])];
const FIRST = `(?:\\./)?(?:src|test)|${TOP.map((name) => name.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')}`;
const PATH = new RegExp(`^(?:${FIRST})/\\S*$`, 'u');
const BARE = new RegExp(`(?<![\\w/.$-])(?:${FIRST})/[\\w./*{}?[\\],$-]+`, 'gu');
/** @type {Map<string, string>} each missing path's failure line, to its repo path, before .gitignore judges it */
const missing = new Map();
const GLOB = /[*{?[]/;
const STRINGS = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
const ARGUMENT = `(?:\\[(?:\\s|,|${STRINGS.source})*\\]|${STRINGS.source})`;
const CALLS = new RegExp(`${STRINGS.source}|\\bimport\\.meta\\.glob(?:<[^()]*>)?\\s*\\(\\s*(${ARGUMENT})`, 'g');
// Preserve strings and line positions while blanking comments. Documentation of deleted paths is not executable code.
/** @param {string} text @param {boolean} shell */
function codeOnly(text, shell) {
  const tokens = shell
    ? /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|#[^\n]*/g
    : /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
  return text.replaceAll(tokens, (/** @type {string} */ token) => (token.startsWith(shell ? '#' : '/') ? token.replaceAll(/[^\n]/g, ' ') : token));
}
/** @param {string} text */
function strings(text) {
  return [...text.matchAll(STRINGS)].filter((m) => !(m[0].startsWith('`') && m[0].includes('${')));
}
// DT2f: a path is present only when git tracks it, as a file or as a folder holding tracked files. A stale untracked copy
// on one disk (a storage pin left by an old build) never counts: a clean checkout, CI and the push gate's copy lack it
// (engine run 47055592018). A path outside the checkout or under node_modules is an install (format's package) and is
// judged on disk; a missing path .gitignore covers is a build output (below). A tree that is not a checkout's root (the
// tests' fixtures) has no index, so there disk presence stands in.
const tracked = existsSync(resolve(ROOT, '.git'))
  ? new Set((spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).stdout ?? '').split('\0').filter(Boolean))
  : undefined;
const trackedFolders = new Set();
for (const file of tracked ?? []) for (let folder = dirname(file); folder !== '.' && !trackedFolders.has(folder); folder = dirname(folder)) trackedFolders.add(folder);
/** @param {string} at an absolute path */
function present(at) {
  const path = relative(ROOT, at);
  if (tracked === undefined || path.startsWith('..') || path.split('/').includes('node_modules')) return existsSync(at);
  return tracked.has(path) || trackedFolders.has(path);
}

/** @param {string} file @param {string} text @param {string} path @param {number} index @param {string} [folder] */
function check(file, text, path, index, folder = ROOT) {
  if (allowed.has(`${file}\0${path}`)) return;
  // Ownership keys may append a declaration name (`path#name`) to an existing module.
  const target = path.split('#')[0] ?? path;
  // Censuses and G571 approvals keep format's logical src/format/x.ts labels (format-package.mjs): check where they live.
  const at = onDisk(folder, target.replace(/^\.\//u, ''));
  const found = GLOB.test(path) ? globSync(at).some((p) => statSync(p).isFile() && present(p)) : present(at);
  if (!found) missing.set(`${file}:${text.slice(0, index).split('\n').length}: ${GLOB.test(path) ? 'empty glob' : 'missing path'} ${path}`, relative(ROOT, at));
}

const tooling = globSync(['src/scripts/**/*.{mjs,js,sh,py,json}', 'src/shards/*/generators/**/*.mjs', 'src/shards/*/blender/**/*.{mjs,py}', 'vite.config.ts', 'vite/**/*.ts', '.oxlintrc.json'], { cwd: ROOT });
for (const file of tooling) {
  if (file === allowFile) continue; // allowances are checked against their named file, not as paths in this JSON
  const text = readFileSync(resolve(ROOT, file), 'utf8');
  const shell = /\.(sh|py)$/.test(file);
  // Python docstrings are documentation, just like JS block comments.
  const source = file.endsWith('.py') ? text.replaceAll(/^[ \t]*(?:"""[\s\S]*?"""|'''[\s\S]*?''')/gm, token => token.replaceAll(/[^\n]/g, ' ')) : text;
  const code = codeOnly(source, shell);
  for (const match of strings(code)) {
    const prefix = code.slice(Math.max(0, match.index - 2), match.index);
    if (file.endsWith('.py') && /\b(?:f|fr|rf)$/iu.test(prefix)) continue;
    const path = match[0].slice(1, -1);
    if (file.endsWith('.py') && /\br$/.test(prefix) && /[\\^$]/.test(path)) continue;
    if (PATH.test(path)) check(file, text, path, match.index);
  }
  // Match standalone tokens, never a suffix of /tmp/.../src or weapons-src/...; punctuation may follow prose paths.
  const unquoted = code.replaceAll(STRINGS, (/** @type {string} */ token) => token.replaceAll(/[^\n]/gu, ' '));
  if (shell) for (const match of unquoted.matchAll(BARE)) check(file, text, match[0].replace(/[.,]$/, ''), match.index);
}

for (const file of globSync(['src/**/*.ts', 'test/**/*.ts'], { cwd: ROOT })) {
  const text = readFileSync(resolve(ROOT, file), 'utf8');
  const code = codeOnly(text, false);
  // Vite's optional generic precedes the call; only the first argument supplies glob patterns.
  for (const call of code.matchAll(CALLS)) for (const match of strings(call[1] ?? '')) {
    const pattern = match[0].slice(1, -1);
    if (pattern.startsWith('!')) continue;
    const folder = pattern.startsWith('/') ? ROOT : dirname(resolve(ROOT, file));
    check(file, text, pattern.startsWith('/') ? pattern.slice(1) : pattern, call.index, folder);
  }
}

// One git call for every missing path: what .gitignore covers a build writes, so a fresh and a built checkout read
// alike. A path is asked twice, as a file and as a folder (`public/assets/physics/` ignores only a folder). A tree that is
// not a checkout's root (the tests' fixtures sit in the ignored tmp/) has nothing ignored.
const paths = [...new Set(missing.values())].flatMap((path) => [path, `${path}/`]);
// DT2f: only a committed .gitignore counts. `-v` names the pattern's source, and a match from this clone's
// .git/info/exclude or a global excludes file (one Mac's stale storage pins sat there) or a `!` pattern is dropped.
const ignoreLines = paths.length === 0 || tracked === undefined ? [] : (spawnSync('git', ['check-ignore', '-v', '--stdin'], { cwd: ROOT, input: paths.join('\n'), encoding: 'utf8' }).stdout ?? '').split('\n');
const ignored = new Set(ignoreLines.flatMap((line) => {
  const match = /^(.*?):\d+:(.*)\t(.*)$/u.exec(line);
  if (match === null) return [];
  const [, source = '', pattern = '', path = ''] = match;
  const committed = source.endsWith('.gitignore') && tracked?.has(relative(ROOT, resolve(ROOT, source)));
  return committed && !pattern.startsWith('!') ? [path] : [];
}));
for (const [failure, path] of missing) if (!ignored.has(path) && !ignored.has(`${path}/`)) failures.add(failure);

// E362 AG9: the same policy also runs in pnpm test, beyond pre-commit and the Vitest CI check.
if (existsSync(resolve(ROOT, 'lint/shard-layout.json'))) for (const failure of checkShards(ROOT)) failures.add(failure);

if (failures.size > 0) {
  console.error(`check-paths: ${failures.size} failure(s)\n${[...failures].sort((a, b) => a.localeCompare(b)).join('\n')}`);
  process.exitCode = 1;
} else console.info('check-paths: all tooling paths and code globs exist');
