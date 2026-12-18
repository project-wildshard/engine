import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

// HOST-AUDIT HA18 (lane nalati-r4): a pinned product with its night's `timed.encounters` row and its elites'
// `elite.construct` and `elite.entry` rows moved onto its patrol stand's `page` (format 0.122.2), the shape Nalati writes
// once it stops writing the three kinds: the plan rows go from `client/plan` and `server/plan`, and the fields no engine
// reads (`species`, `fight`, the construct's `weather` and `night`, which are the page's own) are dropped.
type Row = Readonly<Record<string, unknown>>;
const KINDS = new Set(['timed.encounters', 'elite.construct', 'elite.entry']);
const PLANS = ['client/plan', 'server/plan'];

export function patrolPageMoved(product: ShardFolder): ShardFolder {
  const any = product as unknown as { has: (name: string) => boolean; section: (name: string) => unknown };
  const plan = any.section('client/plan') as { readonly features: readonly Row[] } & Row;
  const row = (kind: string): Row => { const found = plan.features.find(feature => feature['kind'] === kind); if (found === undefined) throw new Error(`No ${kind} row`); return found; };
  const { kind: _timed, species: _species, file, ...night } = row('timed.encounters');
  const { kind: _construct, fight: _fight, weather, night: owner, ...construct } = row('elite.construct');
  const { kind: _entry, owner: entryOwner, ...entry } = row('elite.entry');
  if (weather !== night['weather'] || owner !== night['owner'] || entryOwner !== construct['owner']) throw new Error('The elites name another night, weather or owner');
  const page = { ...night, elites: { ...construct, ...entry } };
  let stood = 0;
  const shardfile = { ...product.shardfile, encounters: product.shardfile.encounters.map(encounter => {
    if (encounter.stand?.kind !== 'patrol') return encounter;
    if (encounter.stand.rows !== file) throw new Error('The night names another file');
    stood++;
    return { ...encounter, stand: { ...encounter.stand, page } };
  }) } as ShardFolder['shardfile'];
  if (stood !== 1) throw new Error('The product stands no patrol');
  const moved = (name: string): unknown => {
    const section = any.section(name) as { readonly features: readonly Row[] } & Row;
    return { ...section, features: section.features.filter(feature => !KINDS.has(feature['kind'] as string)) };
  };
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'shardfile') return shardfile;
    if (key === 'section') return (name: string): unknown => PLANS.includes(name) && any.has(name) ? moved(name) : target.section(name as never);
    const value: unknown = Reflect.get(target, key, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
}
