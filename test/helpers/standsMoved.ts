import { standHostRows, standPageRows } from '../../src/shared/game/shardfile/encounterStands';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

// HOST-AUDIT HA18 (lane enc-home): a pinned product with its fight host rows moved onto their encounter rows' `stand`
// (format 0.120), the shape an `encounters` on zone writes: each `server/boss` and `server/patrol` host row becomes its
// encounter's stand (`kind` for `host`), each `arena-room.entry` page row its room fight's `page`, and the two sections
// and the page rows go. `keep`: the sections and page rows stay too (a world that names its fights twice).
type Row = Readonly<Record<string, unknown>>;
const KINDS: Readonly<Record<string, string>> = { 'boss.arena': 'arena', 'boss.open-arena': 'open-arena', 'boss.ground': 'ground', 'encounter.patrol': 'patrol' };
const SECTIONS = ['server/boss', 'server/patrol'] as const;

/** Which encounter each host row is: `encounters` maps a host's id (or step, or `ground`) to the encounter row's id. */
export function standsMoved(product: ShardFolder, encounters: Readonly<Record<string, string>>, keep = false): ShardFolder {
  const any = product as unknown as { has: (name: string) => boolean; section: (name: string) => unknown };
  const hosts = SECTIONS.flatMap(name => any.has(name) ? (any.section(name) as { readonly hosts: readonly Row[] }).hosts : []);
  const plan = any.section('client/plan') as { readonly features: readonly Row[] } & Row;
  const pages = new Map(plan.features.filter(row => row['kind'] === 'arena-room.entry').map(row => [row['owner'] as string, row]));
  const stands = new Map(hosts.map(row => {
    const { host, ...fields } = row, kind = KINDS[host as string], key = (fields['id'] ?? fields['step'] ?? 'ground') as string;
    if (kind === undefined) throw new Error(`No stand kind for ${String(host)}`);
    const page = pages.get(key), { kind: _kind, owner: _owner, ...entry } = page ?? {};
    return [need(encounters[key], `No encounter for ${key}`), { kind, ...fields, ...page === undefined ? {} : { page: entry } }];
  }));
  const shardfile = { ...product.shardfile, encounters: product.shardfile.encounters.map(row => {
    const stand = stands.get(row.id);
    return stand === undefined ? row : { ...row, stand };
  }) } as ShardFolder['shardfile'];
  const page = keep ? plan : { ...plan, features: plan.features.filter(row => row['kind'] !== 'arena-room.entry') };
  const gone = (name: string): boolean => !keep && (SECTIONS as readonly string[]).includes(name);
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'shardfile') return shardfile;
    if (key === 'has') return (name: string): boolean => !gone(name) && any.has(name);
    if (key === 'section') return (name: string): unknown => {
      if (gone(name)) throw new Error(`Missing section ${name}`);
      return name === 'client/plan' ? page : target.section(name as never);
    };
    const value: unknown = Reflect.get(target, key, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
}
function need<T>(value: T | undefined, message: string): T { if (value === undefined) throw new Error(message); return value; }
/** Nalati's three fights: the King's room, the Titan's open arena and the night patrol. */
export const NALATI_STANDS = { 'nalati.king': 'golden-king', 'nalati.titan': 'storm-titan', 'nalati.patrol': 'nalati.night-patrol' } as const;
/** Pine's one fight: the Antler King's ground fight. */
export const PINE_STANDS = { ground: 'pine.king.boss' } as const;

// HOST-AUDIT HA18 (lane f114-pins2): the way back, for a pin that ships its fights on their stands (Nalati r29, Pine r41):
// each stand's host row goes into the section that held it (`standHostRows`), each room fight's `page` into the page plan
// as its `arena-room.entry` row (`standPageRows`), and the stands go. `keep`: the stands stay too (named twice).
export function standsReturned(product: ShardFolder, keep = false): ShardFolder {
  const any = product as unknown as { has: (name: string) => boolean; section: (name: string) => unknown };
  const sections = standHostRows(product.shardfile.encounters), pages = standPageRows(product.shardfile.encounters);
  if (sections.size === 0) throw new Error('The product stands no fight from its encounters');
  const plan = any.section('client/plan') as { readonly features: readonly Row[] } & Row;
  const page = { ...plan, features: [...plan.features, ...pages] };
  const shardfile = keep ? product.shardfile : { ...product.shardfile, encounters: product.shardfile.encounters.map(row => {
    const { stand: _stand, ...rest } = row;
    return rest;
  }) } as ShardFolder['shardfile'];
  const family = (name: string): readonly Row[] | undefined => sections.get(name as 'server/boss');
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'shardfile') return shardfile;
    if (key === 'has') return (name: string): boolean => family(name) !== undefined || any.has(name);
    if (key === 'section') return (name: string): unknown => {
      const hosts = family(name);
      if (hosts !== undefined) return { version: 1, hosts };
      return name === 'client/plan' ? page : target.section(name as never);
    };
    const value: unknown = Reflect.get(target, key, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
}
