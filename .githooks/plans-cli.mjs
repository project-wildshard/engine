#!/usr/bin/env node
// The plans CLI (meta PLAN-FORMAT PFV3, PFV5). Reads plan files with .githooks/plans.mjs, the one parser every reader
// shares, and checks them against meta docs/flow/PLANS.md.
//
//   node .githooks/plans-cli.mjs [--json] <repo or file>...      the plans: state, N of M, next open row
//   node .githooks/plans-cli.mjs --check <repo or file>...       every rule a file breaks, `path:line: rule (PLANS.md
//                                                                §<section>)`; exit 1 if any
//   node .githooks/plans-cli.mjs --fix [--write] <repo or file>...  rewrite older shapes into the format: prints the
//                                                                diff, and writes only with --write
//
// A repo is read from its working tree: every plan under docs/plans/ and docs/plans-<name>/. A file is read as given;
// its repo path is the part from `docs/` on (so a file outside a plans root is still parsed, as a plan).

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPlan, parsePlan, planFiles, problemLine } from './plans.mjs';
import { fixPlan } from './plans-fix.mjs';

const USAGE = 'usage: plans-cli.mjs [--json | --check | --fix [--write]] <repo or file>...';

/** Every file the arguments name: `{ shown, repoPath, disk, text }`, a repo expanded into its plans. */
export function gather(args, cwd = process.cwd()) {
  const out = [];
  for (const arg of args) {
    const disk = resolve(cwd, arg);
    if (!existsSync(disk)) throw new Error(`${arg}: no such file or folder`);
    if (statSync(disk).isDirectory()) {
      for (const { path, text } of planFiles(disk)) out.push({ shown: relative(cwd, resolve(disk, path)) || path, repoPath: path, disk: resolve(disk, path), text });
    } else {
      const posix = disk.split('\\').join('/');
      const at = posix.lastIndexOf('/docs/');
      out.push({ shown: relative(cwd, disk) || arg, repoPath: at === -1 ? posix.split('/').at(-1) : posix.slice(at + 1), disk, text: readFileSync(disk, 'utf8') });
    }
  }
  return out;
}

/** A unified-style line diff, enough to read a fix: `-` removed, `+` added, two lines of context. */
export function lineDiff(name, before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  // Longest common subsequence over lines; plans are small enough for the table.
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) ops.push([' ', a[i++], j++]);
    else if (i < a.length && (j === b.length || table[i + 1][j] >= table[i][j + 1])) ops.push(['-', a[i++]]);
    else ops.push(['+', b[j++]]);
  }
  const keep = new Set();
  ops.forEach((op, at) => {
    if (op[0] === ' ') return;
    for (let k = Math.max(0, at - 2); k <= Math.min(ops.length - 1, at + 2); k += 1) keep.add(k);
  });
  if (!keep.size) return '';
  const lines = [`--- ${name}`, `+++ ${name} (fixed)`];
  let last = -2;
  ops.forEach((op, at) => {
    if (!keep.has(at)) return;
    if (at !== last + 1) lines.push('@@');
    lines.push(`${op[0]}${op[1]}`);
    last = at;
  });
  return `${lines.join('\n')}\n`;
}

/** One plan as a line: path, state, N of M and the next open row. */
function summary(shown, plan) {
  const next = plan.rows.find((row) => !['done', 'dropped', 'moved'].includes(row.state));
  const state = plan.state?.word ?? (plan.saga && !plan.master ? 'saga member' : 'no State');
  return `${shown}  ${state}  ${plan.progress}${next ? `  next ${next.id ? `${next.id}: ` : ''}${next.title}` : ''}`;
}

/** Run the CLI. Returns the exit code; output goes through `write`. */
export function main(argv, { cwd = process.cwd(), write = (text) => process.stdout.write(text), error = (text) => process.stderr.write(text) } = {}) {
  const flags = new Set(argv.filter((arg) => arg.startsWith('--')));
  const args = argv.filter((arg) => !arg.startsWith('--'));
  const known = new Set(['--json', '--check', '--fix', '--write', '--help']);
  const unknown = [...flags].filter((flag) => !known.has(flag));
  if (flags.has('--help')) {
    write(`${USAGE}\n`);
    return 0;
  }
  if (unknown.length || !args.length || (flags.has('--write') && !flags.has('--fix'))) {
    error(`${unknown.length ? `unknown option ${unknown.join(', ')}\n` : ''}${USAGE}\n`);
    return 2;
  }
  let files;
  try {
    files = gather(args, cwd);
  } catch (caught) {
    error(`${caught.message}\n`);
    return 2;
  }
  if (flags.has('--fix')) {
    for (const file of files) {
      const { text, notes } = fixPlan(file.repoPath, file.text);
      if (text !== file.text) {
        write(lineDiff(file.shown, file.text, text));
        if (flags.has('--write')) writeFileSync(file.disk, text);
      }
      for (const note of notes) write(`note: ${note.replace(file.repoPath, file.shown)}\n`);
    }
    return 0;
  }
  if (flags.has('--check')) {
    let count = 0;
    for (const file of files) {
      for (const problem of checkPlan(file.repoPath, file.text)) {
        write(`${problemLine(file.shown, problem)}\n`);
        count += 1;
      }
    }
    return count ? 1 : 0;
  }
  const plans = files.map((file) => ({ shown: file.shown, plan: parsePlan(file.repoPath, file.text) }));
  if (flags.has('--json')) write(`${JSON.stringify(plans.map(({ shown, plan }) => ({ ...plan, file: shown })), null, 2)}\n`);
  else for (const { shown, plan } of plans) write(`${summary(shown, plan)}\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
