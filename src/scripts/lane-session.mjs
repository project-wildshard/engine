// The live Claude session a lane runs in (meta RETIRE-ODD-JOBS OJ4, OJ7). Lanes are subagents inside a Claude session, so
// no hc terminal is named for them: v0.1.107's merge-back nudge and engine main red run 46530522723 reached nobody. A
// session's transcript names the lanes it ran: the one that briefed `lane \`<lane>\`` owns it, else the one whose own
// turns most often ran under the lane's name (`WS_LANE_NAME=<lane> `, as land.mjs is started) or wrote its receipts
// (`UTC <lane> `). A lane a subagent briefed is named only in that subagent's transcript, `<session>/subagents/*.jsonl`,
// so those count as the session's: main red run 46541792087 sent opus-fer-nightly's note to t1dq, a session that only
// tailed its receipts. Only lines the session wrote count, never a tool's output it read: main red run 50095746408 sent
// CI's shard-pin note to the board session, which reads the whole receipts log every night. A session that runs no
// lanes but quotes their names in its own turns (the board, a plan desk) opts out with the hc label `owns-lanes=no`.
// Meta's scripts/ship-nudge.mjs uses the same rule.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * The live session terminal that owns a lane, or undefined.
 * @param {string} lane
 * @param {readonly {address?: string, state?: string, session?: string}[]} sessions live Claude terminals with their session ids
 * @param {(session: string, needle: string, written?: boolean) => number} mentions lines of that session's transcript
 *   holding the needle (newline-separated alternatives, as grep -F reads them); with `written`, only lines the session
 *   itself wrote, never a tool's output
 * @returns {string | undefined}
 */
export function laneSession(lane, sessions, mentions) {
  if (!lane) return undefined;
  const live = sessions.filter((row) => row.state === 'live' && typeof row.address === 'string' && row.session);
  const briefed = live.find((row) => mentions(row.session ?? '', `lane \`${lane}\``) > 0)?.address;
  if (briefed) return briefed;
  /** @type {string | undefined} */ let best;
  let most = 0;
  for (const row of live) {
    // grep -F reads a newline as "or": one pass for either needle.
    const count = mentions(row.session ?? '', `WS_LANE_NAME=${lane} \nUTC ${lane} `, true);
    if (count > most) { most = count; best = row.address; }
  }
  return best;
}

/**
 * A session's transcript and its subagents' transcripts, those that exist.
 * @param {string} file the session's `<session>.jsonl`
 * @returns {string[]}
 */
export function transcriptFiles(file) {
  const dir = file.replace(/\.jsonl$/u, '/subagents');
  /** @type {string[]} */ let subagents = [];
  try { subagents = readdirSync(dir).filter((name) => name.endsWith('.jsonl')).sort().map((name) => join(dir, name)); } catch { /* none */ }
  return [file, ...subagents].filter((path) => existsSync(path));
}

/**
 * A lane-to-terminal lookup over this machine's live Claude sessions, read once: `hc get` gives each session's id and
 * folder, and its transcript sits under ~/.claude/projects. Anything unreadable yields undefined.
 * @param {(args: string[]) => string} hc runs hc and returns stdout
 * @param {readonly {address?: string, state?: string, agent?: string}[]} terminals `hc ls` rows
 * @param {string} [home]
 * @returns {(lane: string) => string | undefined}
 */
export function sessionLookup(hc, terminals, home = homedir()) {
  /** @type {{address: string, state: string, session: string}[]} */ const sessions = [];
  /** @type {Map<string, string>} */ const files = new Map();
  for (const row of terminals) {
    if (row.agent !== 'claude-code' || row.state !== 'live' || typeof row.address !== 'string' || row.address.includes('/')) continue;
    try {
      const labels = JSON.parse(hc(['get', row.address])).labels ?? {};
      if (!labels.claude_session || !labels.claude_cwd || labels['owns-lanes'] === 'no') continue;
      sessions.push({ address: row.address, state: 'live', session: labels.claude_session });
      files.set(labels.claude_session, join(home, '.claude/projects', String(labels.claude_cwd).replace(/[^A-Za-z0-9]/gu, '-'), `${labels.claude_session}.jsonl`));
    } catch { /* that terminal is skipped */ }
  }
  /** @param {string} session @param {string} needle @param {boolean} [written] */
  const mentions = (session, needle, written = false) => {
    const file = files.get(session);
    const paths = file ? transcriptFiles(file) : [];
    if (paths.length === 0) return 0;
    let out = '';
    // grep exits 1 when no file matches; its stdout still holds the counts. Written lines are the matches that are
    // assistant turns: their top-level `"type":"assistant"` sits unescaped on the line, while every quote inside a tool
    // result's text (such as a tail of the receipts) is escaped. Two fixed-string greps, since a regex is minutes slower.
    try {
      out = written
        ? execFileSync('/bin/sh', ['-c', 'n=$1; shift; grep -h -F -- "$n" "$@" | grep -c -F \'"type":"assistant"\'', 'sh', needle, ...paths],
          { encoding: 'utf8', timeout: 20_000 })
        : execFileSync('grep', ['-c', '-h', '-F', '--', needle, ...paths], { encoding: 'utf8', timeout: 20_000 });
    } catch (error) {
      out = String(/** @type {{stdout?: unknown}} */ (error).stdout ?? '');
    }
    return out.split('\n').reduce((sum, line) => sum + (Number(line.trim()) || 0), 0);
  };
  return (lane) => laneSession(lane, sessions, mentions);
}
