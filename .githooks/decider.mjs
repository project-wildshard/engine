// Meta ONBOARDING ON10, in the kit with ON6: a new decision in this repo's sagas names who made it, someone meta's
// docs/flow/PEOPLE.md lets decide here. Jake decides anywhere, a stage 3 co-lead anywhere, a stage 2 repo owner in the
// sagas of the repos his `**Owns:**` line names, stage 1 in no saga (grill Q9, Q10). The rules are meta's
// scripts/lib/plan-paths.mjs mayDecide and .githooks/plan-size.mjs deciderProblems; this is their copy for the org
// repos, which have no PEOPLE.md of their own.
//
// PEOPLE.md is read from $WILDSHARD_META, else the meta checkout beside the org folder (<org>/../project-wildshard-meta,
// from this repo's own path). With neither (CI, a lone clone) the check is skipped. This repo's name is its canonical
// checkout's folder name, the name `**Owns:**` uses. Escape hatch (J381): ALLOW_DECIDER=1, named in the commit body.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export const PEOPLE = 'docs/flow/PEOPLE.md';
/** Jake's folder: he decides anywhere. */
export const OWNER = 'jake';
const FOLDER = '[a-z][a-z0-9]*';
/** A saga's ledger file: `docs/plans[-<you>]/…/decisions/<file>.md`. */
export const DECISIONS_FILE = new RegExp(`^docs/plans(?:-${FOLDER})?/(?:.+/)?decisions/[^/]+\\.md$`, 'u');

/** A table line's cells, without code ticks. */
const cellsOf = (line) => line.split('|').slice(1, -1).map((cell) => cell.trim().replace(/`/gu, ''));

/** PEOPLE.md's people: its first `Name | Folder | …` table; a `TBD` row is a placeholder. @param {string} text */
export function parsePeople(text) {
  const out = [];
  let inTable = false;
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) {
      if (inTable) break;
      continue;
    }
    const row = cellsOf(line);
    if (!inTable) {
      inTable = /^name$/iu.test(row[0] ?? '') && /^folder$/iu.test(row[1] ?? '');
      continue;
    }
    if (/^[-:\s]+$/u.test(row[0] ?? '')) continue;
    const [name, folder] = row;
    if (name && new RegExp(`^${FOLDER}$`, 'u').test(folder ?? '')) out.push({ name, folder });
  }
  return out;
}

/** The lines under `## <name>` in PEOPLE.md, up to the next heading. @param {string} text @param {string} name */
export function personSection(text, name) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${name}`);
  if (start < 0) return [];
  const end = lines.findIndex((line, at) => at > start && /^#{1,2} /u.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).filter((line) => line.trim() !== '');
}

/** A person's `**Stage:** <n>` and the repos in backticks on `**Owns:**` (stage 1 and none when absent). */
export function stageOf(text, name) {
  const section = personSection(text, name).join('\n');
  const owns = /\*\*Owns:\*\*([^\n]*)/u.exec(section)?.[1] ?? '';
  return { stage: Number(/\*\*Stage:\*\*\s*(\d)/u.exec(section)?.[1] ?? 1), owns: [...owns.matchAll(/`([^`]+)`/gu)].map((match) => match[1]) };
}

/** '' when `name` may make a decision in `repo`'s sagas, else why not. @param {string} text PEOPLE.md */
export function mayDecide(text, name, repo) {
  const person = parsePeople(text).find((one) => one.name.toLowerCase() === String(name).trim().toLowerCase());
  if (!person) return `names no one in meta's ${PEOPLE} as who made it: write \`(<Name>, <date>)\` after its bold title`;
  if (person.folder === OWNER) return '';
  const { stage, owns } = stageOf(text, person.name);
  if (stage >= 3 || (stage === 2 && owns.includes(repo))) return '';
  const where = stage === 2 && owns.length ? `the sagas of ${owns.join(', ')}` : 'their own zone and plans';
  return `${person.name} is at stage ${stage} in meta's ${PEOPLE}, so decides in ${where} until stage 3, not in ${repo}'s sagas`;
}

const DECISION_ROW = /^\|\s*J(\d+)\s*\|\s*(.*)$/u;

/** Who a decision cell names: the first name in the parenthesis after its bold title, `(Jake, 2026-…)`; or ''. */
export const deciderOf = (cell) => /^\*\*.+?\*\*\s*\(([^,()]+?)\s*[,)]/u.exec(cell.trim())?.[1].trim() ?? '';

/**
 * One refusal per decision new in this commit (its J-number in no `before` text) whose maker may not decide in `repo`.
 * @param {string} people PEOPLE.md @param {string} repo @param {readonly string[]} before @param {readonly string[]} after
 */
export function deciderProblems(people, repo, before, after) {
  const was = new Set(before.flatMap((text) => text.split('\n').map((line) => DECISION_ROW.exec(line)?.[1]).filter(Boolean)));
  const out = [];
  for (const text of after) for (const line of text.split('\n')) {
    const match = DECISION_ROW.exec(line);
    if (!match || was.has(match[1])) continue;
    const why = mayDecide(people, deciderOf(match[2]), repo);
    if (why) out.push(`J${match[1]} ${why} (meta ONBOARDING ON10; ALLOW_DECIDER=1 to override)`);
  }
  return out;
}

/**
 * Meta's PEOPLE.md text, or null: $WILDSHARD_META, else `project-wildshard-meta` beside the folder that holds this
 * repo's canonical checkout. @param {string} canonical this repo's canonical checkout @param {NodeJS.ProcessEnv} env
 */
export function readPeople(canonical, env = process.env) {
  const meta = env.WILDSHARD_META ? resolve(env.WILDSHARD_META) : join(dirname(dirname(resolve(canonical))), 'project-wildshard-meta');
  const path = join(meta, PEOPLE);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

/** This repo's name: its canonical checkout's folder. @param {string} canonical */
export const repoName = (canonical) => basename(resolve(canonical));
