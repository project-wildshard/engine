// HOST-AUDIT HA18 and HA29, saves across a switch: a live zone moves a fight's wake and win onto its encounter row's
// `flags`, and its retry onto a respawn post (the row's `respawn` goes). Neither changes what a saved fight's state means:
// the fight's machine, its body and its decision guests are the same. So a save checks its encounter rows without those
// two fields, and a room saved before the switch restores after it. HOST-AUDIT HA19: the same for its `panel`, the
// `ui` boss panel its page draws it with: a page's bar, never the fight's state. HOST-AUDIT HA13: the same for a mover
// row's `view`, the drawn owner its client poses (once the `world.movers` plan row's bindings): never the mover's state.
// HOST-AUDIT HA12: and a winch door row altogether (its state is its world flag).

/** The encounter fields a save's contract leaves out: where a fight wakes, what its win files, where it stands again,
 *  and which panel a page draws it with. */
const UNSAVED = ['flags', 'respawn', 'panel'] as const;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
}
/** One encounter row as a save checks it. */
export function savedEncounterRow(row: unknown): unknown {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  const kept: Record<string, unknown> = { ...row as Record<string, unknown> };
  for (const key of UNSAVED) delete kept[key];
  return kept;
}
/** Whether a saved contract (JSON) is the current one once `pick` has read each side as a save checks it: exact text first,
 *  else both sides parsed, read by `pick` and compared key-sorted. Text that is not JSON matches only exactly. */
export function sameSavedContract(saved: string, current: string, pick: (contract: unknown) => unknown): boolean {
  if (saved === current) return true;
  let before: unknown, now: unknown;
  try { before = JSON.parse(saved); now = JSON.parse(current); } catch { return false; }
  return JSON.stringify(canonical(pick(before))) === JSON.stringify(canonical(pick(now)));
}
/** One mover row as a save checks it: without the drawn owner its client poses (`view`). */
function savedMoverRow(row: unknown): unknown {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  const { view: _view, ...kept } = row as Record<string, unknown>;
  return kept;
}
/** HOST-AUDIT HA12: whether a mover row is a winch door. A door's whole state is its world flag (saved with the world's
 *  flags), it has no end a decision guest is signalled by, and it runs in its own joined step: a zone that turns its doors
 *  into movers changes no decision save, so a save checks the movers without them. */
function doorRow(row: unknown): boolean {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return false;
  const driver = (row as { readonly driver?: unknown }).driver;
  return driver !== null && typeof driver === 'object' && (driver as { readonly kind?: unknown }).kind === 'winch' && (driver as { readonly mode?: unknown }).mode === 'door';
}
/** A contract whose `encounters` list holds encounter rows and whose `movers` list holds mover rows, each read as a save
 *  checks it. */
const eliteRow = (row: unknown): boolean => typeof row === 'object' && row !== null && 'brain' in row && typeof row.brain === 'object' && row.brain !== null
  && 'elite' in row.brain && row.brain.elite === true;
export function savedEncountersContract(contract: unknown): unknown {
  if (contract === null || typeof contract !== 'object' || Array.isArray(contract)) return contract;
  const record = contract as Record<string, unknown>;
  const { encounters, movers } = record;
  // HOST-AUDIT HA18: an elite brain's encounter row (format 0.116 `elite`) is its elite fight's,
  // whose own save holds it: no part of a decision save, so a save from before the elite's row stands under it
  return { ...record, ...(Array.isArray(encounters) ? { encounters: encounters.filter(row => !eliteRow(row)).map(savedEncounterRow) } : {}),
    ...(Array.isArray(movers) ? { movers: movers.filter(row => !doorRow(row)).map(savedMoverRow) } : {}) };
}

// HOST-AUDIT HA19 (`questWasm`, lane zone-fix): a zone that folds its quest chain into a module it already ships (the
// quest table's step rules row carries the `decision`) adds the chain's signal and observation names to that module's
// `shares`, and serves its quest from the table's `servers` row in place of its `server/quest` section. Neither is a
// decision save's state: the chain's progress is the player's flags, the folded names number nothing a save holds (the
// brain's memory is by name), and the servers row is the quest server's, whose own save checks it as the section was
// never checked here. So a save checks each encounter brain's shares without the names the current step decisions
// declare, and its quests without the servers row: a live room saved before the fold restores after it.

/** A brain row's shares without the step decisions' names. */
function withoutFoldedShares(row: unknown, names: ReadonlySet<string>): unknown {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  const { brain } = row as { readonly brain?: unknown };
  if (brain === null || typeof brain !== 'object' || !('shares' in brain) || brain.shares === null || typeof brain.shares !== 'object') return row;
  const shares = Object.fromEntries(Object.entries(brain.shares).map(([kind, list]) => [kind, Array.isArray(list) ? list.filter(name => typeof name !== 'string' || !names.has(name)) : list]));
  return { ...row, brain: { ...brain, shares } };
}
/** The save check of a decision contract whose shard's step decisions declare `names` (none: the encounters' own check). */
export function savedQuestFoldContract(names: ReadonlySet<string>): (contract: unknown) => unknown {
  return contract => {
    const read = savedEncountersContract(contract);
    if (read === null || typeof read !== 'object' || Array.isArray(read)) return read;
    const { encounters, quests, ...rest } = read as Record<string, unknown>;
    const { servers: _servers, ...kept } = quests !== null && typeof quests === 'object' && !Array.isArray(quests) ? quests as Record<string, unknown> : {};
    return { ...rest, ...(encounters === undefined ? {} : { encounters: Array.isArray(encounters) && names.size > 0 ? encounters.map(row => withoutFoldedShares(row, names)) : encounters }),
      ...(quests === undefined ? {} : { quests: quests !== null && typeof quests === 'object' && !Array.isArray(quests) ? kept : quests }) };
  };
}
