// oxlint-disable-next-line import/no-nodejs-modules -- The ports run the shipped product bytes.
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { CreaturesSchema } from '@wildshard/format/creatures';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { serverInputFiles } from '../../src/shared/game/shardfile/serverSkinRigs';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../../src/shared/host/tickProtocol';
import { builtFolder } from '../../src/test/game/builtFolder';

/**
 * HOST-AUDIT HA15 port fixtures: a zone's shipped creature rows moved onto `actors/creatures` camps, as its shard lane
 * writes them, so a test plays the zone on the old host and on the camps side by side. Each spawn group of one species
 * that no fight or spawn script owns becomes one camp with a point per body (its place, yaw, variant, scale, seed and
 * id), so no body moves or is renamed; the rest stay rows. The population's least wind-up is the shard's quickest
 * creature strike, so HD40 slows none.
 */

type SpawnRow = Shardfile['creatures']['spawns'][number];
/** A spawn script's step and the bodies it stands (`actors/spawn-scripts`). */
export interface ScriptSpecies { readonly step: string; readonly species: readonly { readonly id: string; readonly kind: string; readonly variant: string }[] }
let rapier: Rapier | undefined;

/** One spawn group's rows as one camp with a point each. */
function campOfGroup(id: string, rows: readonly SpawnRow[], herd: boolean): Camp {
  const first = rows[0]; if (first === undefined) throw new Error(`Empty group ${id}`);
  const cx = rows.reduce((sum, row) => sum + row.at[0], 0) / rows.length, cz = rows.reduce((sum, row) => sum + row.at[2], 0) / rows.length;
  const radius = Math.max(...rows.map(row => Math.hypot(row.at[0] - cx, row.at[2] - cz))) + 0.5;
  const after = first.respawn, when = first.respawnWhen;
  return {
    id, species: first.species, count: { min: rows.length, max: rows.length }, area: { kind: 'disc', at: [cx, cz], radius },
    brain: first.brain, strike: first.strike,
    ...(herd ? { group: 'herd' as const } : {}),
    ...(first.rank === undefined ? {} : { rank: first.rank }),
    ...(first.leash === undefined ? {} : { leash: first.leash }),
    ...(first.tags === undefined ? {} : { tags: first.tags }),
    ...(after === undefined ? {} : { respawn: { after, scope: 'body' as const,
      ...(when?.spread === undefined ? {} : { spread: when.spread }), ...(when?.away === undefined ? {} : { away: when.away }) } }),
    points: rows.map(row => ({ at: [...row.at], yaw: row.yaw, variant: row.variant, scale: row.scale, seed: row.seed, id: row.id })),
  };
}

/** The zone's creatures with its population groups moved onto camps. `owned` names the groups a fight or script owns. */
export function campedCreatures(shard: Shardfile, owned: ReadonlySet<string>, scripts: readonly ScriptSpecies[] = []): Shardfile['creatures'] {
  const groups = new Map<string, SpawnRow[]>();
  for (const row of shard.creatures.spawns) if (row.group !== undefined) groups.set(row.group, [...groups.get(row.group) ?? [], row]);
  const moved = new Set<string>(), camps: Camp[] = [];
  for (const [id, rows] of groups) {
    const same = (pick: (row: SpawnRow) => unknown): boolean => rows.every(row => JSON.stringify(pick(row)) === JSON.stringify(pick(rows[0] as SpawnRow)));
    if (owned.has(id) || !same(row => row.species) || !same(row => row.brain) || !same(row => row.strike) || !same(row => row.respawn)
      || !same(row => row.respawnWhen) || !same(row => row.rank) || !same(row => row.leash) || !same(row => row.tags)
      || rows.some(row => row.when !== undefined || row.count !== undefined || row.home !== undefined || row.perchBody !== undefined || row.hold !== undefined || row.place !== undefined || row.phaseOffset !== undefined)) continue;
    const camp = campOfGroup(id, rows, true), main = rows[0] as SpawnRow, kind = scripts.find(row => row.step === id);
    // a script's rows the roster stood when it called (a rival of the elite) stand as the camp's own bodies, absent until
    // the script stands them, as its main is
    const mainKind = kind?.species.find(row => row.variant === main.variant)?.kind;
    for (const row of kind?.species ?? []) {
      if (row.kind !== mainKind || camp.points?.some(point => point.variant === row.variant) === true) continue;
      camp.points?.push({ at: [...main.at], yaw: main.yaw, variant: row.variant, scale: 1, seed: main.seed, id: `${id}.${row.id}` });
    }
    const count = camp.points?.length ?? rows.length;
    camps.push({ ...camp, count: { min: count, max: count } });
    for (const row of rows) moved.add(row.id);
  }
  const strikes = shard.rows.strikes.map(row => row.windup).filter(windup => windup > 0);
  const creatures = { ...shard.creatures, spawns: shard.creatures.spawns.filter(row => !moved.has(row.id)), camps,
    population: { seed: 0, windup: { min: strikes.length === 0 ? 0.05 : Math.min(...strikes) } } };
  // the shard lane writes exactly this: it must pass the format's own creature rules
  return v.parse(CreaturesSchema, creatures);
}

/** A zone's shipped product, and a copy whose creatures `edit` rewrites (the rest, its sections included, shared). */
export async function zoneProduct(slug: string, edit?: (shard: Shardfile) => Shardfile['creatures']): Promise<{ product: ShardFolder; assets: Map<string, Uint8Array> }> {
  const directory = builtFolder(slug), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  // the copy keeps `files`, which carries the verified descriptor with it
  const shardfile: Shardfile = edit === undefined ? product.shardfile : { ...product.shardfile, creatures: edit(product.shardfile) };
  // only the files a server reads (as the cook's server pack and the worker carry them), chosen from the edited rows: a
  // species that only a camp stands must still bring its skin rig
  const assets = new Map(serverInputFiles(descriptor.index.files, shardfile)
    .map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  return { product: edit === undefined ? product : { ...product, shardfile }, assets };
}

/** A room resident on a product. */
export async function zoneRoom(input: { product: ShardFolder; assets: Map<string, Uint8Array> }): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return createNativeHeadlessResident({ shard: input.product.shardfile, assets: input.assets, rapier, product: input.product }, undefined, { room: true });
}

/** What a tick leaves in the world: every body's place, health and life, by id, and the blows and deaths that landed. */
export interface WorldTrace { readonly bodies: string[]; readonly events: string[] }
const round = (n: number): string => n.toFixed(4);

/** Step a resident through `tape`, writing each tick's bodies and events. */
export function traceWorld(live: NativeHeadlessResident, tape: readonly (readonly HeadlessCommand[])[], every = 1): WorldTrace {
  const { host } = live, bodies: string[] = [], events: string[] = [];
  host.events.on('damage.dealt', ({ req, killed }) => {
    const target = req.target === undefined ? '?' : String((req.target as { id?: unknown }).id ?? '?');
    events.push(`${String(host.state.tick)} blow ${req.source === 'env' ? 'env' : String(req.source.id)}>${target} ${round(req.amount)}${killed ? ' killed' : ''}`);
  }, host.scope);
  host.events.on('actor.died', ({ actor }) => { events.push(`${String(host.state.tick)} died ${String(actor.id)}`); }, host.scope);
  tape.forEach((commands, index) => {
    live.step([...commands]);
    if (index % every !== 0) return;
    const rows = [...host.entities.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([id, body]) => `${id}:${round(body.position.x)},${round(body.position.y)},${round(body.position.z)}:${round(body.hp)}:${body.alive ? 1 : 0}`);
    bodies.push(`${String(host.state.tick)} ${rows.join(' ')}`);
  });
  return { bodies, events };
}
