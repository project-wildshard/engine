// Meta FAST-ENGINE-RELEASE FER12: each release keeps its stage clock. The staging train, the production half and each
// page-release phase write their stages (start and end, UTC) to one file per release, beside the release evidence in
// ~/.cache/wildshard/plan-artifacts/release-qa/times/<tag>.jsonl, and the merge-back writes one receipt line,
// `TIMES vX.Y.Z <minutes> min, train start to merge-back`. FER14 reads the file; the scratch logs are deleted.
import {appendFileSync, mkdirSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';

/** @typedef {{name: string, start: string, end?: string}} Stage */
/** @typedef {{tag: string, stages: Stage[]}} ReleaseTimes */

/** The folder of every release's clock; WS_RELEASE_TIMES_DIR moves it (tests). @param {NodeJS.ProcessEnv} [env] */
export const timesDir = (env = process.env) => env.WS_RELEASE_TIMES_DIR ?? join(homedir(), '.cache', 'wildshard', 'plan-artifacts', 'release-qa', 'times');

/** @param {string} tag @param {NodeJS.ProcessEnv} [env] */
export const timesFile = (tag, env = process.env) => join(timesDir(env), `${tag}.jsonl`);

/** Every finished stage, by start. @param {string} file @param {string} tag @returns {ReleaseTimes} */
export function readTimes(file, tag) {
  /** @type {Stage[]} */ const stages = [];
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { /* no stage finished yet */ }
  for (const line of text.split('\n')) {
    try {
      const row = /** @type {Partial<Stage>} */ (JSON.parse(line));
      if (typeof row.name === 'string' && typeof row.start === 'string') stages.push({name: row.name, start: row.start, ...(typeof row.end === 'string' ? {end: row.end} : {})});
    } catch { /* a blank or torn line */ }
  }
  return {tag, stages: stages.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))};
}

/**
 * A clock over one release's file. `stage(name)` ends the open stage and starts the next; `end()` ends the open one.
 * Each ended stage is one appended line, so the production upload running beside the staging train never loses the
 * other's stages, and a stage run twice (a rerun after a hold) is a second line: a retry's cost stays visible.
 * @param {string} file @param {string} tag @param {() => Date} [now]
 */
export function stageClock(file, tag, now = () => new Date()) {
  /** @type {{name: string, start: string} | undefined} */ let open;
  const end = () => {
    if (open === undefined) return;
    const row = {...open, end: now().toISOString()};
    open = undefined;
    mkdirSync(dirname(file), {recursive: true});
    appendFileSync(file, `${JSON.stringify({tag, ...row})}\n`);
  };
  return {
    /** @param {string} name */
    stage(name) { end(); open = {name, start: now().toISOString()}; },
    end,
  };
}

/** The TIMES receipt: the first stage's start to the merge-back's end, or undefined until the merge-back ends.
 * @param {ReleaseTimes} times @param {string} [last] */
export function timesLine(times, last = 'merge-back') {
  const first = times.stages[0], done = times.stages.findLast(stage => stage.name === last && stage.end !== undefined);
  if (first === undefined || done?.end === undefined) return undefined;
  const minutes = Math.round((Date.parse(done.end) - Date.parse(first.start)) / 60_000);
  return `TIMES ${times.tag} ${minutes} min, train start to ${last}`;
}
