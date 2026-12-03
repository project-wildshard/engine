// The plan fixer (meta PLAN-FORMAT PFV5): rewrites a plan in an older shape into the format of meta docs/flow/PLANS.md,
// so PFV6 can convert every live plan once (D4). It moves rows, never meaning: the same rows with the same states read
// before and after (plans.test.mjs proves it on every fixture). What needs a person's judgment (a State line with no
// state word, a plan with no State line) is left as it is and named in `notes`.
//
//   - `Status: x` becomes `> **State:** x`; finished reads done, in flight and active read in progress.
//   - A hand-written Progress line goes (D6): N of M is generated.
//   - An older rows table gets the header `| Row | Work | Done when | ... | State |`; each row's state moves out of its
//     work, done-when or Status cell into the State cell, in the row words (D1).
//   - Checklist items and `### <ID>` heading rows become rows of one table. An item's extra paragraphs, and a heading
//     row's body, stay below it as a `### <ID>` brief.
//   - A `**<ID> ...: done**` note far from its row sets the row's State and loses its `: done`.
//   - A QA or asks day's Status column becomes State, its cells in the row words.

import { ASKS_DAY, QA_DAY, ROW_ID, cells, itemLead, kindOf, parsePlan, readRowState, rowTitle, tidy } from './plans.mjs';

const PROGRESS_LINE = /^(?:>[ \t]*)?(?:\*\*)?Progress:?(?:\*\*)?:?[ \t]*\d+\s+of\s+\d+/u;
const STATUS_HEAD = /^(?:>[ \t]*)?(?:\*\*)?Status:(?:\*\*)?[ \t]*/u;
const STATE_HEAD = /^(>[ \t]*)?(\*\*)?State:(\*\*)?[ \t]*/u;
const CHECK_ITEM = /^[-*] \[([ xX])\][ \t]+(.*)$/u;
const ID_SRC = '[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\\d*[a-z]?';
const NO_SHA = 'no sha in the row before PLAN-FORMAT';
const esc = (text) => text.replace(/(?<!\\)\|/gu, '\\|');
const bare = (cell) => cell.replace(/[*`~]/gu, '').trim();

/** The older state words at the start of a raw cell: `{ state, rest }` with `rest` the raw text after, or null. */
function leadWord(raw) {
  const hit = /^[*_\s]*(done|finished|complete|completed|closed|dropped|dead|cut|superseded|retired|folded|moved(?:\s+to)?|parked|held|open|waiting(?:\s+on)?|waits\s+on|blocked(?:\s+on)?)\b(?!\s+when\b)\**[ \t]*[:,.;-]?\**[ \t]*(.*)$/iu.exec(raw.replace(/^~~|~~$/gu, ''));
  if (!hit) return null;
  const word = hit[1].toLowerCase().replace(/\s+/gu, ' ');
  const state = /^(done|finished|complete|completed)$/u.test(word) ? 'done'
    : word === 'closed' ? 'closed'
      : /^(dropped|dead|cut|superseded|retired|folded)$/u.test(word) ? 'dropped'
        : word.startsWith('moved') ? 'moved'
          : word.startsWith('wait') ? 'waiting'
            : word.startsWith('blocked') ? 'blocked' : word;
  return { state, rest: hit[2].trim(), word };
}

/** A State cell in the row words (D1). `plan` is false for a QA or asks day, where a bare done is fine. */
export function stateCell(state, rest = '', { plan = true } = {}) {
  const text = esc(rest.replace(/^[:,.;\s-]+/u, '').trim());
  switch (state) {
    case 'done': return text ? `done ${text}` : plan ? `done, ${NO_SHA}` : 'done';
    case 'closed': return text ? `done: closed, ${text}` : 'done: closed';
    case 'dropped': return `dropped: ${text || 'struck through before PLAN-FORMAT, no reason given'}`;
    case 'moved': return `moved to ${text || 'a row not named'}`;
    case 'parked': return text ? `parked: ${text}` : 'parked';
    case 'held': return `held: ${text || 'not named'}`;
    case 'waiting': return /^[A-Z][a-z]+\b/u.test(text) ? `waiting on ${text}` : `blocked on ${text || 'not named'}`;
    case 'blocked': return `blocked on ${text || 'not named'}`;
    default: return text ? `open: ${text}` : 'open';
  }
}

/** A State line in the format words, or null when it needs a person's judgment. */
function fixStateText(text) {
  const swaps = [
    [/^finished\b/iu, 'done'],
    [/^in flight\b/iu, 'in progress'],
    [/^active\b/iu, 'in progress'],
    [/^blocked\b/iu, 'held, blocked'],
    [/^for review\b/iu, 'ready for review'],
    [/^waiting on ([A-Z][a-z]+)'s review\b/u, 'draft, waiting on $1 to review'],
  ];
  for (const [from, to] of swaps) if (from.test(text)) return text.replace(from, to);
  return null;
}

/** The letters new row IDs take in a plan whose rows have none: the plan ID's initials (PRODUCT-COVERAGE is PC). */
const prefixOf = (planId) => planId.split(/[-.]/u).filter(Boolean).map((word) => word[0]).join('').replace(/[^A-Z]/gu, '') || 'R';

/** A row's Work cell from its lead: `**Title.** rest`. */
const workCell = (title, rest) => esc([title ? `**${title.replace(/\*\*/gu, '')}**` : '', rest].filter(Boolean).join(' ').trim());

/** Split `... Done when X.` into the work and the done-when. */
function splitDoneWhen(text) {
  const at = text.search(/\bDone when\b/u);
  if (at <= 0) return [text, ''];
  return [text.slice(0, at).trim(), text.slice(at + 'Done when'.length).replace(/^[:,\s]+/u, '').trim()];
}

/** A sha a done item names (`done abc1234`, `` `abc1234` ``), for its State cell. */
const shaIn = (text) => /\b(?:done|landed|shipped|pushed)\b[^.|]*?`?\b([0-9a-f]{7,40})\b`?/iu.exec(text)?.[1] ?? /`([0-9a-f]{7,40})`/u.exec(text)?.[1] ?? '';

/**
 * Rewrite one plan into the format. Returns the new text and notes on what it left for a person.
 * @param {string} path the repo path (it sets the kind) @param {string} text
 * @returns {{ text: string, notes: string[] }}
 */
export function fixPlan(path, text) {
  const kind = kindOf(path);
  const plan = parsePlan(path, text);
  const lines = text.split('\n');
  /** Replacements by line index: an array of lines (empty removes it). */
  const out = new Map();
  const notes = [];
  const set = (at, value) => out.set(at, Array.isArray(value) ? value : [value]);

  // The State line.
  if (plan.state) {
    const at = plan.state.line - 1;
    if (plan.state.legacy) {
      const body = lines[at].replace(STATUS_HEAD, '');
      const fixed = fixStateText(body) ?? body;
      set(at, `> **State:** ${fixed}`);
      for (let next = at + 1; next < lines.length; next += 1) {
        const line = lines[next];
        if (!line.trim() || /^(#|\||>|\*\*[A-Z][\w ]*:\*\*)/u.test(line)) break;
        set(next, `> ${line.trim()}`);
      }
    } else {
      const head = STATE_HEAD.exec(lines[at]);
      const body = lines[at].slice(head[0].length);
      const words = /^[`*_]*(draft|ready for review|approved|in progress|building|held|parked|done|open|live|closed)\b/iu;
      if (!words.test(body)) {
        const fixed = fixStateText(body);
        if (fixed) set(at, `${head[1] ?? ''}${head[2] ?? ''}State:${head[3] ?? ''} ${fixed}`);
        else notes.push(`${path}:${at + 1}: the State line leads with no state word; write one by hand`);
      }
    }
  } else if (!(plan.saga && !plan.master)) notes.push(`${path}:1: no State line; write one by hand`);

  // Hand-written Progress lines (D6), with a bare `>` left dangling before them.
  for (const [at, line] of lines.entries()) {
    if (!PROGRESS_LINE.test(line)) continue;
    set(at, []);
    const before = lines[at - 1] ?? '';
    const after = lines[at + 1] ?? '';
    if (/^>\s*$/u.test(before) && !/^>/u.test(after)) set(at - 1, []);
    else if (!before.trim() && !after.trim()) set(at + 1, []);
  }

  if (kind !== 'plan') fixDayTables(lines, set);
  else {
    const used = new Set(plan.rows.map((row) => row.id).filter((id) => ROW_ID.test(id)));
    const prefix = prefixOf(plan.id);
    const nextId = () => {
      let n = 1;
      while (used.has(`${prefix}${n}`)) n += 1;
      used.add(`${prefix}${n}`);
      return `${prefix}${n}`;
    };
    fixRowTables(lines, set, plan, nextId);
    fixLooseRows(lines, set, out, plan, nextId);
  }

  const result = [];
  for (const [at, line] of lines.entries()) {
    if (out.has(at)) result.push(...out.get(at));
    else result.push(line);
  }
  return { text: result.join('\n'), notes };
}

/** A QA or asks day: Status becomes State, and each row's last cell leads with a row word. */
function fixDayTables(lines, set) {
  let inTable = false;
  for (const [at, line] of lines.entries()) {
    if (!line.startsWith('|')) {
      inTable = false;
      continue;
    }
    const row = cells(line);
    if (!inTable) {
      inTable = bare(row[0] ?? '') === '#';
      if (inTable && /^status$/iu.test(bare(row.at(-1)))) set(at, `| ${[...row.slice(0, -1), 'State'].join(' | ')} |`);
      continue;
    }
    if (row.every((cell) => /^:?-+:?$/u.test(cell))) continue;
    const last = row.at(-1) ?? '';
    const read = readRowState(last);
    let cell;
    if (read && read.state === 'waiting' && !read.who) cell = stateCell('blocked', read.detail, { plan: false });
    else if (read) cell = last.replace(/^[*_\s]*(open|done|dropped|moved to|parked|held|waiting on|blocked on)/iu, (word) => word.replace(/^[*_\s]+/u, '').toLowerCase());
    else {
      const said = leadWord(last);
      cell = said ? stateCell(said.state, said.rest, { plan: false }) : stateCell('open', last, { plan: false });
    }
    if (cell !== last) set(at, `| ${[...row.slice(0, -1), cell].join(' | ')} |`);
  }
}

/** Every older rows table, rewritten in place. */
function fixRowTables(lines, set, plan, nextId) {
  const byLine = new Map(plan.rows.map((row) => [row.line, row]));
  const headers = plan.legacy.filter((entry) => entry.shape === 'rows-header').map((entry) => entry.line - 1);
  for (const start of headers) {
    const head = cells(lines[start]);
    const names = head.map((cell) => bare(cell).toLowerCase());
    const stateAt = names.findIndex((name, at) => at > 0 && (name === 'state' || name === 'status'));
    const named = (...words) => names.findIndex((name, at) => at > 0 && at !== stateAt && words.includes(name));
    let workAt = named('work');
    if (workAt === -1) workAt = named('what', 'step', 'title', 'need', 'feature', 'task', 'row', 'finding', 'room');
    if (workAt === -1 && names.length > 1 && stateAt !== 1) workAt = 1;
    const doneAt = named('done when', 'done-when');
    const extras = head.map((cell, at) => ({ cell, at })).filter(({ at }) => at !== 0 && at !== workAt && at !== doneAt && at !== stateAt);
    set(start, `| ${['Row', 'Work', 'Done when', ...extras.map(({ cell }) => bare(cell)), 'State'].join(' | ')} |`);
    for (let at = start + 1; at < lines.length && lines[at].startsWith('|'); at += 1) {
      const row = cells(lines[at]);
      if (row.every((cell) => /^:?-+:?$/u.test(cell))) {
        set(at, `|${Array.from({ length: 4 + extras.length }, () => '---').join('|')}|`);
        continue;
      }
      const parsed = byLine.get(at + 1);
      if (!parsed) continue;
      const rawId = row[0] ?? '';
      let id = bare(rawId);
      let work = workAt === -1 ? '' : row[workAt] ?? '';
      let doneWhen = doneAt === -1 ? '' : row[doneAt] ?? '';
      const lead = /^(\S+)\s+(\(.*\))$/u.exec(id);
      if (lead && ROW_ID.test(lead[1])) {
        // `QK1 (Wave 2)`: the ID, with its note moved into the work.
        id = lead[1];
        work = [lead[2], work].filter(Boolean).join(' ');
      } else if (!ROW_ID.test(id)) {
        work = [`**${tidy(rawId).replace(/\*\*/gu, '')}**`, work].filter((part) => part.replace(/\*/gu, '')).join(' ');
        id = nextId();
      }
      // Where the state came from: the State or Status cell, the work cell's lead, the done-when cell, else the parse.
      let state;
      const statusCell = stateAt === -1 ? '' : row[stateAt] ?? '';
      const fromStatus = statusCell ? leadWord(statusCell) : null;
      if (/^~~/u.test(rawId.trim())) state = stateCell('dropped', fromStatus?.rest || parsed.detail === 'struck through' ? '' : parsed.detail);
      else if (stateAt !== -1) state = fromStatus ? stateCell(fromStatus.state, fromStatus.rest) : stateCell('open', statusCell);
      else {
        const workLead = /^\*\*done\b([^*]*)\*\*[ \t]*[:,.;]?[ \t]*(.*)$/iu.exec(work.trim()) ?? /^done\b[ \t]*[:,.;]?[ \t]*(.*)$/iu.exec(work.trim());
        const comma = /^(\*\*[^*]+\*\*),\s*done\b\s*([^.]*)\.?\s*(.*)$/iu.exec(work.trim());
        const doneLead = leadWord(doneWhen);
        if (workLead && parsed.state === 'done') {
          state = stateCell('done', workLead.length === 3 ? `${workLead[1].trim()}` : '');
          work = (workLead.length === 3 ? workLead[2] : workLead[1]).trim();
        } else if (comma && parsed.state === 'done') {
          state = stateCell('done', comma[2]);
          work = [comma[1], comma[3]].filter(Boolean).join(' ');
        } else if (doneLead && doneLead.state !== 'open') {
          state = stateCell(doneLead.state, doneLead.rest);
          doneWhen = '';
        } else state = stateCell(parsed.state, parsed.state === 'open' ? '' : parsed.detail);
      }
      // A bold note far away (`**CM2 Nalati: done** ...`) wins over an open reading: the parse already applied it.
      if (parsed.state !== 'open' && /^open\b/u.test(state)) state = stateCell(parsed.state, parsed.detail);
      set(at, `| ${[id, work, doneWhen, ...extras.map(({ at: col }) => row[col] ?? ''), state].join(' | ')} |`);
    }
  }
}

const TABLE_HEAD = ['| Row | Work | Done when | State |', '|---|---|---|---|'];

/** What a done row's State cell names: a sha in its text, else the date after its Done, else that none was recorded. */
function doneDetail(text) {
  return shaIn(text) || /\*\*Done\*\*\s*(\d{4}-\d{2}-\d{2})/u.exec(text)?.[1] || /\bdone\b\s*(\d{4}-\d{2}-\d{2})/iu.exec(text)?.[1] || '(no sha recorded)';
}

/** The first clause of an older state's words, for a State cell: `folded into the reviews (2026-11-30)`. */
function clause(said) {
  const words = ['done', 'dropped', 'parked', 'held', 'open'].includes(said.word) ? said.rest : `${said.word} ${said.rest}`;
  const first = words.split(/(?<=[.;:])\s/u)[0].replace(/[.;:,]+$/u, '');
  return first.length > 100 ? `${first.slice(0, 97).replace(/\s+\S*$/u, '')}...` : first;
}

/** Checklist runs and heading rows become tables; bold notes lose their `: done`. */
function fixLooseRows(lines, set, out, plan, nextId) {
  for (const { line, shape } of plan.legacy) {
    if (shape !== 'bold-note') continue;
    set(line - 1, lines[line - 1].replace(/^(\*\*[^*]*?):[ \t]*(?:done|dropped)\*\*/iu, '$1**'));
  }
  const place = (start, end, block) => {
    // A table needs a blank line before and after it.
    const before = start > 0 && lines[start - 1].trim() && !(out.get(start - 1)?.length === 0) ? [''] : [];
    const after = (lines[end] ?? '').trim() ? [''] : [];
    set(start, [...before, ...block, ...after]);
  };

  // Checklist items, one table per run of items with only blank lines between them.
  let run = null;
  const flush = () => {
    if (run) place(run.start, run.end, [...TABLE_HEAD, ...run.table, ...run.briefs]);
    run = null;
  };
  const items = plan.rows.filter((row) => row.legacy === 'checklist');
  const seen = new Set();
  for (const row of items) {
    const at = row.line - 1;
    if (seen.has(at)) continue;
    seen.add(at);
    let end = at + 1;
    while (end < lines.length && (/^\s{2,}\S/u.test(lines[end]) || (!lines[end].trim() && /^\s{2,}\S/u.test(lines[end + 1] ?? '')))) end += 1;
    if (run && lines.slice(run.end, at).some((line) => line.trim())) flush();
    if (!run) run = { start: at, end: at, table: [], briefs: [] };
    for (let gone = run.end; gone < end; gone += 1) if (gone !== run.start) set(gone, []);
    run.end = end;
    const item = CHECK_ITEM.exec(lines[at]);
    const block = lines.slice(at + 1, end);
    const firstBreak = block.findIndex((line) => !line.trim() || /^\s*(?:[-*+]|\d+\.)\s/u.test(line));
    const para = [item[2], ...(firstBreak === -1 ? block : block.slice(0, firstBreak)).map((line) => line.trim())].join(' ');
    const extra = firstBreak === -1 ? [] : block.slice(firstBreak);
    const sameLine = plan.rows.filter((candidate) => candidate.line === row.line);
    if (sameLine.length > 1 || (row.state === 'dropped' && para.startsWith('~~'))) {
      const why = clause({ word: 'dropped', rest: para.replace(/~~[^~]*~~/gu, '').trim().replace(/^[.;:,\s]+/u, '').replace(/^dropped\b[:,]?\s*/iu, '') });
      for (const dropped of sameLine) run.table.push(`| ${dropped.id || nextId()} | ${workCell(dropped.title, '')} |  | ${stateCell('dropped', why)} |`);
      continue;
    }
    const lead = itemLead(para);
    const id = lead.id && ROW_ID.test(lead.id) ? lead.id : nextId();
    const rest = lead.id ? lead.rest : para;
    const [work, doneWhen] = splitDoneWhen(rest);
    const said = leadWord(rest);
    const detail = row.state === 'done' ? doneDetail(para) : said && row.state !== 'open' ? clause(said) : row.detail;
    run.table.push(`| ${id} | ${workCell(lead.bold ? lead.raw : '', work)} | ${esc(doneWhen)} | ${stateCell(row.state, detail)} |`);
    if (extra.some((line) => line.trim())) {
      const dedent = Math.min(...extra.filter((line) => line.trim()).map((line) => /^\s*/u.exec(line)[0].length));
      run.briefs.push('', `### ${id} ${lead.bold ? lead.title : rowTitle(work)}`, '', ...extra.map((line) => line.slice(dedent)).join('\n').trim().split('\n'));
    }
  }
  flush();

  // Heading rows: one table before the first, each heading's body left below as its brief.
  const heads = plan.rows.filter((row) => row.legacy === 'heading-row');
  if (!heads.length) return;
  const table = [...TABLE_HEAD];
  for (const row of heads) {
    const at = row.line - 1;
    const body = [];
    for (let next = at + 1; next < lines.length && !/^#{1,3} /u.test(lines[next]); next += 1) body.push(lines[next]);
    const found = /\bDone when\b[:,]?\s*([^\n]*?\.)(?:\s|$)/u.exec(body.map((line) => line.trim()).join(' '))?.[1] ?? '';
    const doneWhen = /^[-*]\s/u.test(found) ? '' : found;
    const first = body.find((line) => line.trim()) ?? '';
    const said = leadWord(first);
    const detail = row.state === 'done' ? doneDetail(first) : said && row.state !== 'open' ? clause(said) : row.detail;
    table.push(`| ${row.id} | ${workCell(row.title, '')} | ${esc(doneWhen)} | ${stateCell(row.state, detail)} |`);
  }
  const first = heads[0].line - 1;
  const prior = out.get(first) ?? [lines[first]];
  const before = first > 0 && lines[first - 1].trim() ? [''] : [];
  set(first, [...before, ...table, '', ...prior]);
}
