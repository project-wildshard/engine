// HOST-AUDIT HA17 (lane ha17-6): a native world's group runner, named by the plan. The `riding.groups` host read one file,
// the native group rows (packs and herds, the raid delay, bounds, contacts), and stood them. Every law in those rows
// already runs as its guest in the zone's module group step (its pasture module), its words in the call's bank, so the row
// added only its place. With the plan's `groups` (format 0.118) the same rows stand where the host stood: after the
// environment they sense through, before the elites and the hunt that read them (groupRuntime.ts, unchanged).

/** What a lent runner does to the rows it stands: nothing for the reference, a change for a test that must go red. */
export type GroupRowsLaw = (rows: unknown) => unknown;
let lent: GroupRowsLaw | undefined;
/** A test lends the runner: a world that stands while it is lent stands its `riding.groups` row's rows as the plan's
 *  `groups`, through the lent law, and the host row does not stand. Returns the call that takes it back. */
export function lendGroupRunner(law: GroupRowsLaw): () => void {
  if (lent !== undefined) throw new Error('A group runner is already lent');
  lent = law;
  return () => { lent = undefined; };
}
/** The lent runner's law, if one is lent. */
export function lentGroupRunner(): GroupRowsLaw | undefined { return lent; }
