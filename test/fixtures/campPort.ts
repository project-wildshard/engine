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
import { madeUpShelter } from './returnPrograms';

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

/** Ids of the bodies the camps stand that the old host never stood as rows: an elite's rivals (the roster made them
 *  when its script called) and a camp on its own stream (HOST-AUDIT Wave 2's hidden bodies, Pine's hares). */
export const NOT_ROWS = /(?:\.rival\d+|^pine\.hares\.\d+)(?=:|$)/u;

/**
 * The inverse of `campedCreatures`, for a zone whose shard lane shipped its camps (Pine r25, Driftwood r20): the old
 * host's rows, read back from the camps' points (place, yaw, variant, scale, seed, id, the camp's id as the group), in
 * the old rows' order (`creature:<n>` ascending, the named rows where the product keeps them). Checked against the last
 * pins of rows when the camps were pinned: Pine r21 back exactly; Driftwood r16 but one `respawnWhen.fade` (1.5 s on
 * creature:21), which a camp's respawn could not say before format `camps[].respawn.fade` (read here by `Reflect.get`,
 * as the engine reads it). The camps go, so the old roster, habitat and rain shelter stand.
 */
export function uncampedCreatures(shard: Shardfile): Shardfile['creatures'] {
  const made: SpawnRow[] = [];
  for (const camp of shard.creatures.camps ?? []) {
    if (camp.stream === 'own') continue;
    if (camp.points === undefined) throw new Error(`Camp ${camp.id} draws its bodies: no rows to read back`);
    for (const point of camp.points) {
      if (NOT_ROWS.test(point.id ?? '')) continue;
      if (point.id === undefined || point.variant === undefined || point.yaw === undefined || point.seed === undefined || typeof point.scale !== 'number') throw new Error(`Camp ${camp.id} has a drawn point`);
      const respawn = camp.respawn, when = respawn === undefined ? {} : {
        ...(respawn.spread === undefined ? {} : { spread: respawn.spread }), ...(respawn.away === undefined ? {} : { away: respawn.away }),
        ...(typeof Reflect.get(respawn, 'fade') === 'number' ? { fade: Reflect.get(respawn, 'fade') as number } : {}) };
      made.push({ at: [...point.at], brain: camp.brain, group: camp.id, id: point.id, scale: point.scale, seed: point.seed, species: camp.species,
        strike: camp.strike, variant: point.variant, yaw: point.yaw,
        ...(camp.rank === undefined ? {} : { rank: camp.rank }),
        ...(camp.leash === undefined ? {} : { leash: camp.leash }),
        ...(camp.tags === undefined ? {} : { tags: camp.tags }),
        ...(respawn === undefined ? {} : { respawn: respawn.after, ...(Object.keys(when).length === 0 ? {} : { respawnWhen: when }) }) });
    }
  }
  const number = (row: SpawnRow): number | undefined => { const at = /^creature:(\d+)$/u.exec(row.id)?.[1]; return at === undefined ? undefined : Number(at); };
  made.sort((a, b) => (number(a) ?? 0) - (number(b) ?? 0));
  // each made row goes before the first kept `creature:<n>` row past it; with none, after the last kept one, or first
  const spawns = [...shard.creatures.spawns];
  for (const row of made) {
    const n = number(row) ?? 0, past = spawns.findIndex(kept => (number(kept) ?? -1) > n);
    const last = spawns.reduce((at, kept, index) => number(kept) === undefined ? at : index, -1);
    spawns.splice(past !== -1 ? past : last + 1, 0, row);
  }
  const { camps: _camps, population: _population, ...rest } = shard.creatures;
  return v.parse(CreaturesSchema, { ...rest, spawns });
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

/** The made-up herd shelter's tuning: a forest's (big trees from 20 m, the bodies 2.2 m off a trunk and 3.5 m about it). */
const SHELTER_LOOK = { kinds: ['deer', 'elk', 'boar'], bigTree: 20, reach: 90, clear: 2.2, spotR: 3.5, homeR: 10, homeHold: 90, wet: 0.3, dry: 0.05,
  heightBias: 0.8, coverBias: 12 };
const SHELTER = 'actors/shelter.json', ROSTER = 'actors/roster.json', WEATHER = 'world/weather.json';

/**
 * The old host's product from a product that ships camps (a fresh load: its sections are its own): its rows read back
 * (`uncampedCreatures`), the camps' own sim scripts (a script that commands `camp.*`, Pine r25's camp-goal rain shelter)
 * cut with them, and, where the zone ships a roster but no herd shelter (Pine from r25), a made-up herd shelter
 * (`madeUpShelter`; ZONE-SNAPSHOTS J507, no zone copy) on the roster's own environment and the zone's weather step, so
 * the old roster, elites, night script and rain shelter all stand.
 */
export async function asRows(product: ShardFolder): Promise<ShardFolder> {
  const shardfile: Shardfile = { ...product.shardfile, creatures: uncampedCreatures(product.shardfile) };
  const sections = outputDescriptor(shardfile)?.sections as Map<string, unknown> | undefined;
  if (sections === undefined) throw new Error('Missing sections');
  const scripts = sections.get('sim/scripts');
  if (Array.isArray(scripts)) sections.set('sim/scripts', scripts.filter(row => !(v.is(v.looseObject({ commands: v.array(v.string()) }), row) && row.commands.some(command => command.startsWith('camp.')))));
  if (product.hasFile(SHELTER) || !product.hasFile(ROSTER) || !product.hasFile(WEATHER)) return { ...product, shardfile };
  const roster = v.parse(v.looseObject({ environment: v.string(), step: v.string(), limit: v.number() }), JSON.parse(new TextDecoder().decode(await product.file(ROSTER))));
  const weather = v.parse(v.looseObject({ air: v.looseObject({ step: v.string() }) }), JSON.parse(new TextDecoder().decode(await product.file(WEATHER))));
  const shelter = { environment: roster.environment, herdLimit: roster.limit, look: SHELTER_LOOK, program: madeUpShelter, roster: roster.step,
    step: 'marsh.rain-shelter', weather: weather.air.step };
  const bytes = new TextEncoder().encode(JSON.stringify(shelter));
  return { ...product, shardfile, hasFile: name => name === SHELTER || product.hasFile(name),
    file: name => name === SHELTER ? Promise.resolve(bytes) : product.file(name),
    json: ((name: string) => name === SHELTER ? Promise.resolve(shelter) : product.json(name as never)) as ShardFolder['json'] };
}

/** `asRows` of a zone's shipped product, with the server files a room reads. */
export async function rowsProduct(slug: string): Promise<{ product: ShardFolder; assets: Map<string, Uint8Array> }> {
  const shipped = await zoneProduct(slug, uncampedCreatures);
  return { product: await asRows(shipped.product), assets: shipped.assets };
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
