import { parsePlaceTags, type PlaceVolume } from '@wildshard/format/placeTags';
import type { Camp, CREATURE_MOVES, Leash } from '@wildshard/format/population';
import { fnv1a32, Rng, validateRngState, type RngState } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import * as v from 'valibot';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { outputDescriptor } from './outputDescriptor';

/**
 * HOST-AUDIT HA15 (G8): the engine stands a shard's `actors/creatures` camps as spawn rows, so every spawn reader (bodies,
 * brains, conditions, respawns, ranks, leashes) reads a camp's bodies as it reads an authored row's.
 *
 * Each camp stands a seeded number of bodies (`count.min` to `count.max`) of its one species, at seeded places in its
 * area (a disc, a ring, or a `world/tags` volume), each with a seeded variant (a rare roll first, then one of its
 * `variants`, else the species' first), a seeded yaw and its own seed. The layout is drawn from the camp's `seed`, else
 * from the population's `seed` and the camp's id, so every reader, the page's included, stands the same bodies. A body's
 * id is `<camp>.<n>`, from 1. The population's `slots` caps the bodies the camps stand together, in camp order.
 *
 * A camp with `points` stands one body per point (the count is still drawn, but no place is retried); a point's
 * place, yaw, variant, scale, seed and id replace the draws, so a port keeps its bodies where they stood. A camp's
 * `scale` (one number, or a `[min, max]` drawn from the body's seed) and `rank` go on each row, and the camp's id is
 * each body's spawn group (a herd's, a fight's, an elite's). The camps' rows stand before the authored rows.
 *
 * A camp's `when`, `leash` (else the population's), `respawn` (its `after`, `spread` and `away`) and `tags` go on each
 * row. A camp that rides a mover is laid out in the mover's frame at its rest pose. Its `moves`, `group`, `level`,
 * `shelter` and a respawn's `scope` and `unseen` are kept beside the rows (`campOf`) for the systems that read them.
 */

type SpawnRow = Shardfile['creatures']['spawns'][number];
type CreatureMove = (typeof CREATURE_MOVES)[number];

/** What a camp body keeps of its camp beyond its spawn row. */
export interface CampBody { readonly camp: Camp; readonly index: number }

const MAX_TRIES = 8;
// keyed by the camps list, which every copy of the shard (camped, counted) shares, so a reader of any copy finds them
const camped = new WeakMap<Shardfile, Shardfile>(), stood = new WeakSet<Shardfile>(), bodies = new WeakMap<readonly Camp[], ReadonlyMap<string, CampBody>>();

/** A camp's own seed: its `seed`, else the population's seed and the camp's id. */
export function campSeed(camp: Pick<Camp, 'id' | 'seed'>, population: number | undefined): number {
  return camp.seed ?? fnv1a32(`${String(population ?? 0)}:${camp.id}`);
}

/** A point in a volume's footprint, in the cell's frame (a volume that rides something stands at its declared place). */
function inVolume(shape: PlaceVolume['shape'], rng: Rng): [number, number, number] {
  const [x, y, z] = shape.at;
  if (shape.kind === 'box') {
    const lx = (rng.next() * 2 - 1) * shape.half[0], lz = (rng.next() * 2 - 1) * shape.half[2], yaw = shape.yaw ?? 0;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    return [x + lx * cos + lz * sin, y, z - lx * sin + lz * cos];
  }
  const r = shape.radius * Math.sqrt(rng.next()), a = rng.next() * Math.PI * 2;
  return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
}

/** Where one body of a camp stands, in the camp's frame. */
function placeIn(camp: Camp, volumes: ReadonlyMap<string, PlaceVolume>, rng: Rng): [number, number, number] {
  const area = camp.area, y = camp.elevation ?? 0;
  if (area.kind === 'volume') {
    const volume = volumes.get(area.volume);
    if (volume === undefined) throw new Error(`Camp ${camp.id} names the undeclared volume ${area.volume}`);
    const at = inVolume(volume.shape, rng);
    return [at[0], camp.elevation ?? at[1], at[2]];
  }
  const a = rng.next() * Math.PI * 2;
  const r = area.kind === 'disc' ? area.radius * Math.sqrt(rng.next())
    : Math.sqrt(area.inner * area.inner + rng.next() * (area.outer * area.outer - area.inner * area.inner));
  return [area.at[0] + r * Math.cos(a), y, area.at[1] + r * Math.sin(a)];
}

/** A camp body's variant: a rare roll first, then one of the camp's variants, else the species' first. */
function variantOf(camp: Camp, first: string, rng: Rng): string {
  let roll = rng.next();
  for (const rare of camp.rare ?? []) { if (roll < rare.chance) return rare.variant; roll -= rare.chance; }
  const variants = camp.variants ?? [];
  return variants.length === 0 ? first : variants[Math.floor(rng.next() * variants.length)] ?? first;
}

/** A camp body's scale: the camp's own, or drawn from its range by the body's own seed (last, so the camp's stream is
 *  unchanged), else 1. */
function scaleOf(scale: Camp['scale'], seed: number): number {
  if (scale === undefined) return 1;
  if (typeof scale === 'number') return scale;
  const [least, most] = scale;
  return least + new Rng(seed).next() * (most - least);
}

/** Names in order, numbers as numbers (`creature:9` before `creature:10`). */
const BY_NAME = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });
/** The spawn rows one shard's camps stand, and what each body keeps of its camp. */
export function campSpawnRows(shard: Pick<Shardfile, 'creatures' | 'rows' | 'movers'>, tagsSection: unknown): { rows: SpawnRow[]; bodies: Map<string, CampBody> } {
  const { camps = [], population } = shard.creatures, rows: SpawnRow[] = [], out = new Map<string, CampBody>();
  if (camps.length === 0) return { rows, bodies: out };
  const volumes = new Map<string, PlaceVolume>();
  if (tagsSection !== undefined) for (const volume of parsePlaceTags(tagsSection).volumes ?? []) volumes.set(volume.id, volume);
  const species = new Map(shard.rows.species.map(row => [row.id, row])), taken = new Set(shard.creatures.spawns.map(row => row.id));
  let room = population?.slots ?? Infinity;
  for (const camp of camps) {
    const row = species.get(camp.species);
    if (row === undefined) throw new Error(`Camp ${camp.id} names the undeclared species ${camp.species}`);
    const rng = new Rng(campSeed(camp, population?.seed)), first = row.variants[0]?.id ?? '';
    // a camp with points stands one body at each (the format holds min = max = its points)
    const drawn = camp.count.min + Math.floor(rng.next() * (camp.count.max - camp.count.min + 1));
    const want = camp.points === undefined ? drawn : camp.points.length, count = Math.min(want, room);
    room -= count;
    const mover = camp.mover === undefined ? undefined : shard.movers.find(entry => entry.id === camp.mover);
    if (camp.mover !== undefined && mover === undefined) throw new Error(`Camp ${camp.id} rides the undeclared mover ${camp.mover}`);
    const leash: Leash | undefined = camp.leash ?? population?.leash;
    for (let index = 1; index <= count; index++) {
      const point = camp.points?.[index - 1], id = point?.id ?? `${camp.id}.${String(index)}`;
      if (taken.has(id)) throw new Error(`Camp body ${id} shares a spawn row's id`);
      taken.add(id);
      // every draw stays in its order (place, variant, yaw, seed); a point's own value replaces the drawn one
      let at = placeIn(camp, volumes, rng);
      if (point === undefined) for (let tries = 1; tries < MAX_TRIES && rows.some(other => Math.hypot(other.at[0] - at[0], other.at[2] - at[2]) < 0.5); tries++) at = placeIn(camp, volumes, rng);
      else at = [...point.at];
      if (mover !== undefined) {
        const yaw = mover.euler.y, cos = Math.cos(yaw), sin = Math.sin(yaw);
        at = [mover.at.x + at[0] * cos + at[2] * sin, mover.at.y + at[1], mover.at.z - at[0] * sin + at[2] * cos];
      }
      const fade = camp.respawn === undefined ? undefined : fadeOf(camp.respawn);
      const drawnVariant = variantOf(camp, first, rng), drawnYaw = rng.next() * Math.PI * 2, drawnSeed = (rng.next() * 0x1_0000_0000) >>> 0;
      const variant = point?.variant ?? drawnVariant, yaw = point?.yaw ?? drawnYaw, seed = point?.seed ?? drawnSeed;
      rows.push({
        id, species: camp.species, variant, brain: camp.brain, strike: camp.strike, seed, scale: point?.scale ?? scaleOf(camp.scale, seed), at, yaw,
        // the camp's bodies are its spawn group, as a hand-listed group's rows were (its fights, programs and herd find them)
        group: camp.id,
        ...(camp.rank === undefined ? {} : { rank: camp.rank }),
        ...(camp.tags === undefined ? {} : { tags: camp.tags }),
        ...(camp.when === undefined ? {} : { when: camp.when }),
        ...(leash === undefined ? {} : { leash }),
        ...(camp.respawn === undefined ? {} : {
          respawn: camp.respawn.after,
          ...(camp.respawn.spread === undefined && camp.respawn.away === undefined && fade === undefined ? {} : { respawnWhen: {
            ...(camp.respawn.spread === undefined ? {} : { spread: camp.respawn.spread }),
            ...(camp.respawn.away === undefined ? {} : { away: camp.respawn.away }),
            ...(fade === undefined ? {} : { fade }) } }),
        }),
      });
      out.set(id, { camp, index });
    }
  }
  // the bodies stand in the order of their names, numbers as numbers, never their camps': the step order a body thinks and
  // touches in is its own, so a port that gathers interleaved spawn rows into camps keeps every body's turn (HA15)
  rows.sort((a, b) => BY_NAME.compare(a.id, b.id));
  return { rows, bodies: out };
}

/** HOST-AUDIT HA15 (format `camps[].respawn.fade`, read off the row so it reads on either pin): the seconds the fallen
 *  body fades once its return's conditions hold, a spawn row's `respawnWhen.fade`. */
function fadeOf(respawn: object): number | undefined {
  const fade: unknown = Reflect.get(respawn, 'fade');
  return typeof fade === 'number' ? fade : undefined;
}

/** HD40: every creature strike row winds up for at least the population's least wind-up, on the server, whoever
 *  watches. A row already slower keeps its own. */
export function flooredStrikes(strikes: Shardfile['rows']['strikes'], least: number): Shardfile['rows']['strikes'] {
  return strikes.some(row => row.windup < least) ? strikes.map(row => row.windup < least ? { ...row, windup: least } : row) : strikes;
}

/** HOST-AUDIT Wave 2 (format 0.110 `camps[].standsAfter`, read off the row so it reads on either pin): the roster in
 *  creation order. A camp's bodies stand right after the spawn row its `standsAfter` names; a camp naming none stands
 *  before every row, as since 0.100. In each place the bodies keep name order (`campSpawnRows`). Creation order is step
 *  order, so a port off rows that made one row before its herds keeps every touch. */
export function campRoster(rows: readonly SpawnRow[], made: readonly SpawnRow[], owners: ReadonlyMap<string, CampBody>): SpawnRow[] {
  const anchor = (row: SpawnRow): string | undefined => {
    const camp = owners.get(row.id)?.camp, after: unknown = camp === undefined ? undefined : Reflect.get(camp, 'standsAfter');
    return typeof after === 'string' ? after : undefined;
  };
  const named = new Set(rows.map(row => row.id));
  for (const row of made) {
    const target = anchor(row);
    if (target !== undefined && !named.has(target)) throw new Error(`Camp body ${row.id} stands after ${target}, which is no spawn row`);
  }
  const after = (id: string | undefined): SpawnRow[] => made.filter(row => anchor(row) === id);
  return [...after(undefined), ...rows.flatMap(row => [row, ...after(row.id)])];
}

/** The shard as the simulation stands it: its camps as spawn rows (`campRoster`), and its strikes floored at the least
 *  wind-up (HD40). A shard with neither is itself. */
export function campedShard(shard: Shardfile): Shardfile {
  const camps = shard.creatures.camps ?? [], least = shard.creatures.population?.windup.min ?? 0;
  const slow = least > 0 && shard.rows.strikes.some(row => row.windup < least);
  if (stood.has(shard) || (camps.length === 0 && !slow)) return shard;
  const known = camped.get(shard); if (known !== undefined) return known;
  const made = campSpawnRows(shard, camps.length === 0 ? undefined : outputDescriptor(shard)?.sections.get('world/tags'));
  // the rows keep their identity unless a strike was floored: readers cache by them (a fight's program, its decisions)
  const strikes = flooredStrikes(shard.rows.strikes, least);
  const out: Shardfile = { ...shard, rows: strikes === shard.rows.strikes ? shard.rows : { ...shard.rows, strikes },
    creatures: { ...shard.creatures, spawns: campRoster(shard.creatures.spawns, made.rows, made.bodies) } };
  camped.set(shard, out); stood.add(out);
  if (shard.creatures.camps !== undefined) bodies.set(shard.creatures.camps, made.bodies);
  return out;
}

/** The camp one stood body came from, or undefined for an authored row (or a shard `campedShard` did not stand). */
export function campOf(shard: Pick<Shardfile, 'creatures'>, id: string): CampBody | undefined {
  const camps = shard.creatures.camps;
  return camps === undefined ? undefined : bodies.get(camps)?.get(id);
}

/** Whether a shard declares camps: once it does, its one-zone population files stop standing bodies (HA15's fallback). */
export function declaresCamps(shard: Pick<Shardfile, 'creatures'>): boolean { return (shard.creatures.camps ?? []).length > 0; }

/** The movement modes a camp body uses (walk when its camp names none). */
export function campMoves(shard: Pick<Shardfile, 'creatures'>, id: string): readonly CreatureMove[] { return campOf(shard, id)?.camp.moves ?? ['walk']; }

/** HOST-AUDIT Wave 2 (format 0.110 `camps[].stream`): the camp whose own stream a stood body's brain draws from, when its
 *  camp says `own`; null for the world's one `ai` stream (every authored row, and a camp saying `shared` or nothing).
 *  Read off the row, so it reads on either pin. */
export function campStreamOf(shard: Pick<Shardfile, 'creatures'>, id: string): string | null {
  const camp = campOf(shard, id)?.camp;
  return camp !== undefined && Reflect.get(camp, 'stream') === 'own' ? camp.id : null;
}

/** Where a room keeps its camps' own streams: one adapter, made with the first, so a room with none saves as before. */
const CAMP_STREAMS = 'camps.streams';
const SavedStreams = v.array(v.tuple([v.pipe(v.string(), v.minLength(1), v.maxLength(128)), v.unknown()]));
const campStreams = new WeakMap<SimHost, Map<string, Rng>>();
/** One camp's stream in a room's book: seeded from the room's seed and the camp id on first use. */
function streamOf(host: SimHost, book: Map<string, Rng>, camp: string): Rng {
  let rng = book.get(camp);
  if (rng === undefined) { rng = new Rng(fnv1a32(`${String(host.rng.seedValue)}:camp:${camp}`)); book.set(camp, rng); }
  return rng;
}
/** A camp's own ai stream on `host`: seeded from the room's seed and the camp id, saved and restored with the room. */
export function campStream(host: SimHost, camp: string): Rng {
  let book = campStreams.get(host);
  if (book === undefined) {
    const own = new Map<string, Rng>(); book = own; campStreams.set(host, own);
    host.adapters.set(CAMP_STREAMS, { snapshot: () => [...own].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([id, rng]) => [id, { ...rng.snapshot() }]),
      restore: saved => {
        const rows = v.parse(SavedStreams, saved);
        if (new Set(rows.map(([id]) => id)).size !== rows.length) throw new Error('Invalid saved camp streams');
        for (const [id, state] of rows) { validateRngState(state as RngState); streamOf(host, own, id).restore(state as RngState); }
      } });
  }
  return streamOf(host, book, camp);
}

const hostCamps = new WeakMap<SimHost, Pick<Shardfile, 'creatures'>>();
/** The world's camps, for the brains that see only spawn rows (`bodyAiStream`); one binding a host, set before its brains. */
export function bindCampStreams(host: SimHost, shard: Pick<Shardfile, 'creatures'>): void { hostCamps.set(host, shard); }
/** The ai stream a body's brain on `host` draws from: its camp's own, else the shared one (`campStreamOf`). */
export function bodyAiStream(host: SimHost, id: string): Rng {
  const shard = hostCamps.get(host), camp = shard === undefined ? null : campStreamOf(shard, id);
  return camp === null ? host.rng.stream('ai') : campStream(host, camp);
}
