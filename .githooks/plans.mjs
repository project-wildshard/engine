// One plan parser and one check (meta PLAN-FORMAT PFV2, PFV3; Jake, 2026-11-30: "a plan parser/validator ... so that
// this shit is structured and can be reasoned about"). Every reader of plan files (meta's STATE and its hooks, the
// Herdr Plans panel, this kit's commit gate) asks this module, so they agree on what a plan is, which rows it has and
// what N of M means. The format is written in meta docs/flow/PLANS.md (PLAN-FORMAT D7); each rule below names its
// section there. The same file ships in every org repo's .githooks/ and as a pinned copy in meta: no imports.
//
// The format, in short:
//   - A plan is a .md under docs/plans/ or docs/plans-<name>/ whose name ends in plan.md or that has a State line.
//   - Its State line, `> **State:** <word>, <date>...`, leads with one of STATE_WORDS. A saga member with none takes its
//     master's (J543). A QA or asks day leads with open, live, closed or done.
//   - Its rows sit in tables headed `| Row | Work | Done when | State |` (more columns may sit before State). A QA or
//     asks day's table is headed `| # | ... | State |`.
//   - A row's State cell leads with one of ROW_WORDS (D1). N of M is done over every row but dropped and moved ones
//     (D2); parked rows count as open (D3). No hand-written Progress line (D6).
//
// Until every live plan is converted (PFV6, D4) the parser also reads the older shapes, marking each read `legacy` with
// its line: other row-table headers, `- [x] **ID ...**` checklists, `### ID` heading rows, `**ID ...: done**` notes,
// state words in the work or done-when cell, struck IDs, `Status:` lines and hand Progress lines.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** The words a plan's State line may lead with, and what each means (PLANS.md "The plan file"). */
export const STATE_WORDS = ['draft', 'ready for review', 'approved', 'in progress', 'building', 'held', 'parked', 'done'];
/** The words a QA or asks day's State line may lead with. */
export const DAY_WORDS = ['open', 'live', 'closed', 'done'];
/** The words a row's State cell may lead with (D1). Every one but done, dropped and moved is an open row. */
export const ROW_WORDS = ['open', 'done', 'dropped', 'moved to', 'parked', 'held', 'waiting on', 'blocked on'];
/** The header of a plan's rows table (D1). */
export const ROWS_HEADER = ['Row', 'Work', 'Done when', 'State'];

const ROOT = /^docs\/plans(?:-([a-z][a-z0-9]*))?\//u;
const NOT_A_PLAN = /(?:^|\/)(?:README|STATE|MACHINES|INDEX)\.md$|-SAGA\.md$|\/(?:support|archive|grill|decisions)\//u;
const SAGA = /(?:^|\/)([A-Z0-9][A-Z0-9-]*-SAGA)\/[^/]+$/u;
/** A QA day: `<date>-<model>-qa-PLAN.md` or `<date>-<model>-qa-mini-PLAN.md`. */
export const QA_DAY = /(?:^|\/)\d{4}-\d{2}-\d{2}-[a-z0-9]+-qa(?:-mini)?-PLAN\.md$/u;
/** An asks day: `<plans root>/asks/<date>-<model>-asks-PLAN.md`. */
export const ASKS_DAY = /(?:^|\/)asks\/\d{4}-\d{2}-\d{2}-[a-z0-9]+-asks-PLAN\.md$/u;
const STATE_LINE = /^(?:>[ \t]*)?(?:\*\*)?State:(?:\*\*)?[ \t]*(.*)$/u;
const STATUS_LINE = /^(?:>[ \t]*)?(?:\*\*)?Status:(?:\*\*)?[ \t]*(.*)$/u;
const STATUS_WORD = /^\W*(draft|ready|in progress|in flight|building|active|held|blocked|done|finished|parked|waiting|approved)\b/iu;
const PROGRESS_LINE = /^(?:>[ \t]*)?(?:\*\*)?Progress:?(?:\*\*)?:?[ \t]*\d+\s+of\s+\d+/u;
/**
 * A row ID: a capital, then letters and digits with at least one digit (`PFV1`, `HA4a`, `K1b2`, `S1.2`) or a lettered
 * suffix (`ZC-F`); two or more capitals (`DG`); or a number.
 */
export const ROW_ID = /^(?:(?=\S*(?:\d|-[A-Z]))[A-Z][A-Za-z0-9]*(?:[-.][A-Za-z0-9]+)*|[A-Z]{2,}|\d+[a-z]?)$/u;
const CHECK_ITEM = /^[-*] \[([ xX])\][ \t]+(.*)$/u;
const ID_SRC = '[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\\d*[a-z]?';
const HEADING_ROW = new RegExp(`^###[ \\t]+(${ID_SRC})(?:[.:])?[ \\t]+(.*)$`, 'u');
const BOLD_NOTE = new RegExp(`^\\*\\*(${ID_SRC})\\b[^*]*?:[ \\t]*(done|dropped)\\*\\*[ \\t]*(.*)$`, 'iu');

/** A table line's cells, trimmed. A `\|` inside a cell is kept. */
export const cells = (line) => line.replace(/\\\|/gu, '\u0000').split('|').slice(1, -1).map((cell) => cell.replaceAll('\u0000', '\\|').trim());
const bare = (cell) => cell.replace(/[*`]/gu, '').trim();
const isRule = (row) => row.length > 0 && row.every((cell) => /^:?-+:?$/u.test(cell.replace(/\s/gu, '')));
/** Markdown reduced to one plain line: no bold or code marks, links as their text. */
export const tidy = (text) => text.replace(/\*\*|~~/gu, '').replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1').replace(/\s+/gu, ' ').trim();
const unquoted = (text) => text.replace(/"[^"\n]*"|“[^”\n]*”|`[^`\n]*`|\*"[^"\n]*"\*/gu, '');
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 3).replace(/\s+\S*$/u, '')}...`);

/** A row's short title: its first bold words, else its first sentence. */
export function rowTitle(work, max = 80) {
  const bold = /\*\*(.+?)\*\*/u.exec(work)?.[1];
  return clip(tidy(bold ?? work.split(/(?<=\.)\s/u)[0]).replace(/[.:;,]+$/u, ''), max);
}

/** The model families a plan's name may carry. */
const MODEL = '(?:opus|fable|codex|sonnet|haiku|claude|gpt[a-z0-9.]*)';

/** The plan's ID from its file name: `2026-11-30-opus-plan-format-PLAN.md` is PLAN-FORMAT. */
export function planId(path) {
  const name = path.split('/').at(-1).replace(/\.md$/iu, '');
  return name
    .replace(/^0review-/u, '')
    .replace(new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${MODEL}-`, 'u'), '')
    .replace(new RegExp(`^${MODEL}-\\d{4}-\\d{2}-\\d{2}-`, 'u'), '')
    .replace(/^\d{4}-\d{2}-\d{2}-/u, '')
    .replace(/-plan$/iu, '')
    .toUpperCase();
}

/** The kind of a plan file: a QA day, an asks day or a plan. */
export const kindOf = (path) => (QA_DAY.test(path) ? 'qa' : ASKS_DAY.test(path) ? 'asks' : 'plan');

/** True for a path, with its text, that is a plan file under a plans root (PLANS.md "The plan file"). */
export function isPlan(path, text = '') {
  if (!ROOT.test(path) || !path.endsWith('.md') || NOT_A_PLAN.test(path)) return false;
  // A moved-path stub (meta's moved-paths.mjs) is a pointer to where the plan went, not a plan.
  if (/^<!-- moved-stub/u.test(text)) return false;
  if (/plan\.md$/iu.test(path)) return true;
  return text.split('\n').some((line) => STATE_LINE.test(line) || (STATUS_LINE.test(line) && STATUS_WORD.test(STATUS_LINE.exec(line)[1])));
}

/** A State line's leading word, normalised: draft, review, approved, building, held, parked, done, open; or null. */
export function stateWord(text, kind = 'plan') {
  const t = text.replace(/[`*_]/gu, '').trim().toLowerCase();
  if (kind !== 'plan') {
    if (/^(open|live)\b/u.test(t)) return 'open';
    if (/^(closed|done)\b/u.test(t)) return 'done';
    return null;
  }
  if (/^draft\b/u.test(t)) {
    if (/^draft,?\s+parked\b/u.test(t)) return 'parked';
    if (/^draft,?\s+(for review|waiting on [a-z]+('s)? (to )?review)/u.test(t)) return 'review';
    return 'draft';
  }
  if (/^(ready for review|for review|waiting on [a-z]+('s)? review)/u.test(t)) return 'review';
  if (/^(in progress|in flight|building|active|approved and building)\b/u.test(t)) return 'building';
  if (/^approved\b/u.test(t)) return 'approved';
  if (/^held\b/u.test(t)) return 'held';
  if (/^parked\b/u.test(t)) return 'parked';
  if (/^(done|finished)\b/u.test(t)) return 'done';
  return null;
}

/** True when a State line leads with a word of the format (not an older one such as finished or in flight). */
function formatStateWord(text, kind) {
  const t = text.replace(/[`*_]/gu, '').trim().toLowerCase();
  const words = kind === 'plan' ? STATE_WORDS : DAY_WORDS;
  return words.some((word) => t.startsWith(word) && /^(?:$|[^a-z0-9])/u.test(t.slice(word.length)));
}

/** The State line: its text (continuation lines joined), its line number and its word; null when there is none. */
function readState(lines, kind) {
  for (const [at, line] of lines.entries()) {
    const status = STATUS_LINE.exec(line);
    const state = STATE_LINE.exec(line);
    const hit = state ?? (status && STATUS_WORD.test(status[1]) ? status : null);
    if (!hit) continue;
    const quoted = line.startsWith('>');
    const parts = [hit[1]];
    for (const next of lines.slice(at + 1)) {
      if (quoted ? !/^>\s*\S/u.test(next) || /^>\s*\*\*[A-Z][\w ]*:\*\*/u.test(next) : !next.trim() || /^(#|\||>|\*\*[A-Z][\w ]*:\*\*)/u.test(next)) break;
      parts.push(next.replace(/^>\s?/u, ''));
    }
    const text = tidy(parts.join(' '));
    return { word: stateWord(text, kind), text, line: at + 1, legacy: !state };
  }
  return null;
}

/**
 * A State cell read by the format (D1): `{ state, detail, who }`, or null when it leads with no row word.
 * `done abc123` is done with detail `abc123`; `waiting on Jake` is waiting with who `Jake`.
 */
export function readRowState(cell) {
  const text = tidy(cell.replace(/`/gu, ''));
  const hit = /^(open|done|dropped|moved to|parked|held|waiting on|blocked on)\b[:,.]?\s*(.*)$/iu.exec(text);
  if (!hit) return null;
  const word = hit[1].toLowerCase();
  const state = { 'moved to': 'moved', 'waiting on': 'waiting', 'blocked on': 'blocked' }[word] ?? word;
  const who = state === 'waiting' || state === 'blocked' ? /^([A-Z][a-z]+)\b/u.exec(hit[2])?.[1] ?? '' : '';
  return { state, detail: hit[2].trim(), who };
}

/** An older cell's state word (legacy reads), mapped onto the row words; null when it says none. */
function legacyWord(text) {
  const t = text.replace(/^[*~_\s`]+/u, '');
  const hit = /^(done|finished|complete|completed|closed|dropped|dead|cut|superseded|retired|folded|moved|parked|held|open|waiting|waits|blocked)\b(?!\s+when\b)[*:,.]*\s*(.*)$/iu.exec(t);
  if (!hit) return null;
  const word = hit[1].toLowerCase();
  const state = ['done', 'finished', 'complete', 'completed', 'closed'].includes(word) ? 'done'
    : ['dropped', 'dead', 'cut', 'superseded', 'retired', 'folded'].includes(word) ? 'dropped'
      : word === 'waits' ? 'waiting' : word;
  const detail = tidy(hit[2].replace(/^\*\*\s*/u, '').replace(/^to\s+/iu, state === 'moved' ? '' : 'to '));
  const who = state === 'waiting' || state === 'blocked' ? /^(?:on\s+)?([A-Z][a-z]+)\b/u.exec(detail)?.[1] ?? '' : '';
  // Waiting on something that is not a person is blocked on it.
  return { state: state === 'waiting' && !who ? 'blocked' : state, detail: detail.replace(/^on\s+/u, ''), who };
}

/** A row-table header: which columns hold the ID, the work, the done-when and the state; null for other tables. */
function readHeader(row, kind) {
  const names = row.map((cell) => bare(cell).toLowerCase());
  const first = names[0];
  if (kind !== 'plan') {
    if (first !== '#') return null;
    const stateAt = names.lastIndexOf('state');
    const statusAt = names.lastIndexOf('status');
    const at = stateAt !== -1 ? stateAt : statusAt;
    // An asks day's words sit after its When column: the title comes from them, not the time.
    const work = Math.max(1, names.findIndex((name, at) => at > 0 && /words$|^ask$/u.test(name)));
    return { id: 0, work, doneWhen: -1, state: at, format: stateAt === names.length - 1 && stateAt > 0, names };
  }
  const isRows = first === 'row' || first === 'id' || (first === '#' && ['step', 'row', 'work', 'task'].includes(names[1]));
  if (!isRows) return null;
  const format = names.length >= 4 && row[0] === 'Row' && row[1] === 'Work' && row[2] === 'Done when' && row.at(-1) === 'State';
  const find = (...words) => names.findIndex((name, at) => at > 0 && words.includes(name));
  const state = format ? names.length - 1 : find('state', 'status');
  return { id: 0, work: names.length > 1 && state !== 1 ? 1 : -1, doneWhen: find('done when', 'done-when'), state, format, names };
}

/** The struck IDs of a line (`~~**ZC2 ...**~~ ~~**ZC3 ...**~~`): each a dropped row. */
function struckIds(text) {
  return [...text.matchAll(new RegExp(`~~\\**(${ID_SRC})\\b([^~]*)~~`, 'gu'))].map((hit) => ({ id: hit[1], title: tidy(hit[2]).replace(/[.:;,]+$/u, '') }));
}

/** A checklist item's ID and title: `**ZR1 Freeze it.** more` or `**F1** SDK: more`. */
export function itemLead(text) {
  const plain = text.replace(/^~~/u, '');
  const whole = new RegExp(`^\\*\\*(${ID_SRC})[.:]?\\s+([^*]+?)\\*\\*`, 'u').exec(plain);
  if (whole) return { id: whole[1], title: whole[2].replace(/[.:;,]+$/u, '').trim(), rest: plain.slice(whole[0].length).replace(/^~~/u, '').trim(), bold: true, raw: whole[2].trim() };
  const idOnly = new RegExp(`^(\\**)(${ID_SRC})[.:]?\\1[.:]?\\s+(.*)$`, 'u').exec(plain);
  if (idOnly && /\d|-[A-Z]/u.test(idOnly[2])) return { id: idOnly[2], title: rowTitle(idOnly[3]), rest: idOnly[3], bold: false };
  return { id: '', title: rowTitle(plain), rest: plain, bold: false };
}

/**
 * Read one plan file. `path` is its repo path (it sets the kind, person and saga); `text` its contents.
 * @returns {{ id: string, path: string, person: string, saga: string, master: boolean, kind: string,
 *   state: { word: string|null, text: string, line: number, legacy: boolean } | null,
 *   rows: { id: string, title: string, state: string, detail: string, who: string, line: number, legacy: string }[],
 *   done: number, total: number, progress: string, waits: { id: string, who: string, title: string, line: number }[],
 *   legacy: { line: number, shape: string }[] }}
 */
export function parsePlan(path, text) {
  const kind = kindOf(path);
  const lines = text.split('\n');
  const state = readState(lines, kind);
  const legacy = [];
  const rows = [];
  if (state?.legacy) legacy.push({ line: state.line, shape: 'status-line' });

  // Tables first: every rows table, format or older.
  let header = null;
  let fenced = false;
  for (const [at, line] of lines.entries()) {
    // A table inside a ``` fence is an example (a template in write-plan, a sample in a brief), never rows.
    if (/^\s*(```|~~~)/u.test(line)) fenced = !fenced;
    if (fenced || !line.startsWith('|')) {
      header = null;
      continue;
    }
    const row = cells(line);
    if (header === null) {
      header = readHeader(row, kind) ?? false;
      if (header && !header.format) legacy.push({ line: at + 1, shape: 'rows-header' });
      continue;
    }
    if (!header || isRule(row)) continue;
    const rawId = row[header.id] ?? '';
    const id = bare(rawId).replace(/~~/gu, '');
    if (!id) continue;
    const work = header.work === -1 ? '' : row[header.work] ?? '';
    const title = rowTitle(work || id);
    if (header.format) {
      const read = readRowState(row[header.state] ?? '');
      rows.push({ id, title, state: read?.state ?? 'open', detail: read?.detail ?? '', who: read?.who ?? '', line: at + 1, legacy: '' });
      continue;
    }
    rows.push({ id, title, ...legacyTableState(row, header, rawId), line: at + 1, legacy: 'rows-header' });
  }

  // Checklists, heading rows and bold notes: older shapes only.
  const ids = new Set(rows.map((row) => row.id));
  let section = '';
  let inFence = false;
  for (const [at, line] of lines.entries()) {
    if (/^```/u.test(line)) inFence = !inFence;
    if (inFence) continue;
    if (/^## /u.test(line)) section = line.slice(3).trim();
    const item = CHECK_ITEM.exec(line);
    if (item) {
      legacy.push({ line: at + 1, shape: 'checklist' });
      const struck = struckIds(item[2]);
      if (struck.length > 1 || (struck.length === 1 && item[2].startsWith('~~'))) {
        const why = tidy(item[2].replace(/~~[^~]*~~/gu, '')).replace(/^[.;:,\s]+/u, '');
        for (const hit of struck) rows.push({ id: hit.id, title: hit.title, state: 'dropped', detail: why, who: '', line: at + 1, legacy: 'checklist' });
        continue;
      }
      const lead = itemLead(item[2]);
      const said = legacyWord(lead.rest);
      const state = item[1] === ' ' ? (said && said.state !== 'done' ? said : { state: 'open', detail: '', who: '' }) : (said && said.state !== 'open' ? said : { state: 'done', detail: '', who: '' });
      rows.push({ id: lead.id, title: clip(tidy(lead.title), 80), ...state, line: at + 1, legacy: 'checklist' });
      ids.add(lead.id);
      continue;
    }
    const heading = HEADING_ROW.exec(line);
    if (heading && /\d/u.test(heading[1]) && !/^[–-]/u.test(heading[2]) && !ids.has(heading[1]) && /rows|milestone|work/iu.test(section || 'rows')) {
      legacy.push({ line: at + 1, shape: 'heading-row' });
      const body = lines.slice(at + 1).find((next) => next.trim()) ?? '';
      const said = /^#/u.test(body) ? null : legacyWord(body);
      rows.push({ id: heading[1], title: clip(tidy(heading[2]).replace(/[.:;,]+$/u, ''), 80), ...(said && said.state !== 'open' ? said : { state: 'open', detail: '', who: '' }), line: at + 1, legacy: 'heading-row' });
      ids.add(heading[1]);
      continue;
    }
    const note = BOLD_NOTE.exec(line);
    if (note) {
      legacy.push({ line: at + 1, shape: 'bold-note' });
      const row = rows.find((candidate) => candidate.id === note[1] && candidate.legacy);
      if (row) Object.assign(row, { state: note[2].toLowerCase(), detail: clip(tidy(note[3]), 120) });
    }
  }
  for (const [at, line] of lines.entries()) if (PROGRESS_LINE.test(line)) legacy.push({ line: at + 1, shape: 'progress-line' });
  rows.sort((a, b) => a.line - b.line);
  legacy.sort((a, b) => a.line - b.line);

  const counted = rows.filter((row) => row.state !== 'dropped' && row.state !== 'moved');
  const done = counted.filter((row) => row.state === 'done').length;
  const saga = SAGA.exec(path)?.[1] ?? '';
  const master = /-master-PLAN\.md$/iu.test(path) || /\bsaga master\b/iu.test(state?.text ?? '');
  return {
    id: planId(path),
    path,
    person: ROOT.exec(path)?.[1] ?? '',
    saga,
    master,
    kind,
    state,
    rows,
    done,
    total: counted.length,
    progress: `${done} of ${counted.length}`,
    waits: waitsOf(state, rows, lines),
    legacy,
  };
}

/** An older table row's state: its State or Status column, else a state word in another cell, else open. */
function legacyTableState(row, header, rawId) {
  if (/^~~/u.test(rawId.trim())) return { state: 'dropped', detail: 'struck through', who: '' };
  if (header.state !== -1) {
    const said = legacyWord(row[header.state] ?? '');
    if (said) return said;
    const text = tidy(row[header.state] ?? '');
    return { state: 'open', detail: text, who: '' };
  }
  for (const [at, cell] of row.entries()) {
    if (at === header.id) continue;
    const plain = cell.replace(/^[*_\s]+/u, '');
    if (at === header.work) {
      // In the work cell only a leading done (`**Done 2026-11-11** ...`, `**Title**, done abc`) or a struck cell counts:
      // "**Dead → delete**" there is the row's title (HOST-AUDIT HA4c), not its state.
      if (/^~~/u.test(cell.trim()) && /~~\s*$/u.test(cell.trim())) return { state: 'dropped', detail: 'struck through', who: '' };
      const lead = /^\**done\b(?!\s+when\b)\**[:,.]?\s*(.*)$/iu.exec(plain);
      if (lead) return { state: 'done', detail: tidy(lead[1]).split(/(?<=\.)\s/u)[0].slice(0, 120), who: '' };
      const comma = /^\*\*[^*]+\*\*,\s*done\b\s*(.*)$/iu.exec(cell.split(/\.[*_~]*\s/u)[0]);
      if (comma) return { state: 'done', detail: tidy(comma[1]), who: '' };
      continue;
    }
    const said = legacyWord(cell);
    if (said && said.state !== 'open') return said;
  }
  return { state: 'open', detail: '', who: '' };
}

/** What in a plan waits on a person: its State line (id ''), then each open row that says so. */
function waitsOf(state, rows, lines) {
  const out = [];
  const names = (text) => [...new Set([...unquoted(text).matchAll(/\b(?:[Ww]aiting|[Ww]aits|[Bb]locked) on ([A-Z][a-z]+)\b/gu)].map((hit) => hit[1]))];
  if (state && !['done'].includes(state.word ?? '')) {
    for (const who of names(state.text)) {
      const on = new RegExp(`\\b(?:waiting|waits|blocked) on ${who}\\b`, 'iu');
      const sentence = state.text.split(/(?<=[.;])\s+/u).find((part) => on.test(unquoted(part))) ?? state.text;
      const title = /\breview\b/iu.test(sentence) ? `the plan waits on ${who}'s review` : `its State: ${clip(sentence.replace(/(?<!\.)[.;]+$/u, ''), 120)}`;
      out.push({ id: '', who, title, line: state.line });
    }
  }
  for (const row of rows) {
    if (row.state === 'done' || row.state === 'dropped' || row.state === 'moved') continue;
    if (!row.legacy) {
      if ((row.state === 'waiting' || row.state === 'blocked') && row.who) out.push({ id: row.id, who: row.who, title: row.title, line: row.line });
      continue;
    }
    for (const who of names(lines[row.line - 1] ?? '')) out.push({ id: row.id, who, title: row.title, line: row.line });
  }
  return out;
}

/** Row states that are no longer the plan's open work: done, and dropped or moved out of it (D2). Parked is open (D3). */
export const CLOSED_ROW = new Set(['done', 'dropped', 'moved']);

/** A plan's open rows: every row not done, dropped or moved, parked and held ones included (D3). */
export const openRowsOf = (plan) => plan.rows.filter((row) => !CLOSED_ROW.has(row.state));

/** The next row to build: the first open row that is not parked; null when there is none. */
export const nextRowOf = (plan) => plan.rows.find((row) => !CLOSED_ROW.has(row.state) && row.state !== 'parked') ?? null;

/** A plan's open "Ship and verify end to end" row, which holds its archive until a release proves it; null when none. */
export const openShipRowOf = (plan) => openRowsOf(plan).find((row) => /ship and verify end to end/iu.test(row.title)) ?? null;

// --- the check (PFV3) ---

const RULES = {
  'state-missing': ['a plan needs a State line, "> **State:** <word>, <date>."', 'The plan file'],
  'state-word': ['the State line leads with one of: ', 'The plan file'],
  'status-line': ['a "Status:" line is the old shape; write "> **State:** <word>, <date>."', 'The plan file'],
  'rows-header': ['a rows table is headed | Row | Work | Done when | State | (more columns may sit before State)', 'Rows and progress'],
  'day-header': ['a QA or asks day\'s table is headed | # | ... | State |', 'QA and asks days'],
  checklist: ['a checklist item is a row in the old shape; rows go in the rows table', 'Rows and progress'],
  'heading-row': ['a "### <ID>" heading with no table row is a row in the old shape; add it to the rows table', 'Rows and progress'],
  'bold-note': ['a "**<ID> ...: done**" note is the old shape; the row\'s State cell says it', 'Rows and progress'],
  'progress-line': ['a hand-written Progress line; N of M is generated from the rows (D6)', 'Rows and progress'],
  'row-id': ['a row ID is capital letters and a number (PFV1, HA4a), or a number in a QA or asks day', 'Rows and progress'],
  'row-duplicate': ['a row ID appears twice among the rows still open or done', 'Rows and progress'],
  'row-state': ['a State cell leads with open, done <sha>, dropped: <why>, moved to <PLAN> <row>, parked, held: <what>, waiting on <Name> or blocked on <what>', 'Rows and progress'],
};

/** The rules a plan file breaks: `{ line, rule, message, section }`, sorted by line. Archived plans are not checked. */
export function checkPlan(path, text) {
  const plan = parsePlan(path, text);
  const out = [];
  const add = (line, rule, extra = '') => out.push({ line, rule, message: RULES[rule][0] + extra, section: RULES[rule][1] });
  const lines = text.split('\n');
  if (!plan.state) {
    if (!(plan.saga && !plan.master && plan.kind === 'plan')) add(1, 'state-missing');
  } else if (plan.state.legacy) add(plan.state.line, 'status-line');
  else if (!formatStateWord(plan.state.text, plan.kind)) add(plan.state.line, 'state-word', (plan.kind === 'plan' ? STATE_WORDS : DAY_WORDS).join(', '));
  for (const { line, shape } of plan.legacy) {
    if (shape === 'status-line') continue;
    if (shape === 'rows-header') add(line, plan.kind === 'plan' ? 'rows-header' : 'day-header');
    else add(line, shape);
  }
  const seen = new Map();
  for (const row of plan.rows) {
    if (row.legacy) continue;
    const idOk = plan.kind === 'plan' ? ROW_ID.test(row.id) : /^\d+[a-z]?$/u.test(row.id);
    if (!idOk) add(row.line, 'row-id', `: "${row.id}"`);
    if (row.state !== 'dropped' && row.state !== 'moved') {
      if (seen.has(row.id)) add(row.line, 'row-duplicate', `: ${row.id}, first on line ${seen.get(row.id)}`);
      else seen.set(row.id, row.line);
    }
    const cell = cells(lines[row.line - 1]).at(-1) ?? '';
    const read = readRowState(cell);
    const needsDetail = read && plan.kind === 'plan' && ['done', 'dropped', 'moved', 'held', 'blocked'].includes(read.state) && !read.detail;
    if (!read || needsDetail || (read.state === 'waiting' && !read.who)) add(row.line, 'row-state', `: "${clip(tidy(cell), 60)}"`);
  }
  return out.sort((a, b) => a.line - b.line);
}

/** One check problem as the CLI and the gate print it. */
export const problemLine = (path, problem) => `${path}:${problem.line}: ${problem.message} (PLANS.md §${problem.section})`;

/**
 * The commit gate (PFV4): what a commit may not do to its plan files. A new plan is in the format. A plan in the
 * format stays in it. A plan still in an older shape may be edited, but may not gain a row in an older shape: until
 * PFV6 converts it (D4) its rows are read as they are, and new ones go in a rows table.
 * @param {{ path: string, before: string|null, after: string }[]} changes each staged plan file: its text at HEAD (null
 *   when new; the old path's text for a rename) and its staged text
 * @returns {string[]} the refusal lines, empty when the commit may go ahead
 */
export function gateProblems(changes) {
  const out = [];
  for (const { path, before, after } of changes) {
    if (!isPlan(path, after)) continue;
    const now = checkPlan(path, after);
    if (before === null || !checkPlan(path, before).length) {
      out.push(...now.map((problem) => problemLine(path, problem)));
      continue;
    }
    const old = parsePlan(path, before);
    const ids = new Set(old.rows.map((row) => row.id));
    const unnamed = old.rows.filter((row) => row.legacy && !row.id).length;
    const fresh = parsePlan(path, after).rows.filter((row) => row.legacy);
    const added = [...fresh.filter((row) => row.id && !ids.has(row.id)), ...fresh.filter((row) => !row.id).slice(unnamed)];
    for (const row of added) {
      out.push(`${path}:${row.line}: a new row in an older shape (${row.legacy}); put it in a | Row | Work | Done when | State | table, or convert the plan first with node .githooks/plans-cli.mjs --fix --write ${path} (PLANS.md §Rows and progress)`);
    }
  }
  return out;
}

// --- reading a repo ---

/** Every plan file under a repo's plans roots, in its working tree: `{ path, text }` with repo paths. */
export function planFiles(dir) {
  const docs = join(dir, 'docs');
  if (!existsSync(docs)) return [];
  const out = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      if (name.startsWith('.')) continue;
      const full = join(folder, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.md')) {
        const path = relative(dir, full).split(sep).join('/');
        if (!ROOT.test(path) || NOT_A_PLAN.test(path)) continue;
        const text = readFileSync(full, 'utf8');
        if (isPlan(path, text)) out.push({ path, text });
      }
    }
  };
  for (const name of readdirSync(docs).sort()) if (/^plans(?:-[a-z][a-z0-9]*)?$/u.test(name) && statSync(join(docs, name)).isDirectory()) walk(join(docs, name));
  return out;
}

/** Every plan in a repo's working tree, parsed. */
export const scanRepo = (dir) => planFiles(dir).map(({ path, text }) => parsePlan(path, text));
