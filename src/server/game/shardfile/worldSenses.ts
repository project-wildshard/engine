// HOST-AUDIT HA20 (G14): the world's half of senses and stealth, `actors/senses`, on the server. A species' own senses
// (`bindCreatureSenses`) read it through `hostWorldSenses`:
//   - cover: a player standing in a `world/tags` volume (or a tagged point's radius) of a cover row's tags, crouched (when
//     the row takes a crouch) or still (when it takes stillness), is noticed only within the row's `notice` metres. Never
//     while mounted or carried aboard, nor while one of the row's own exceptions holds (sprinting, striking). A `field`
//     cover with a `worldField` hides where that `look.fields` channel is at least its `min` at the player's feet (and,
//     when it also names tags, inside them); only a baked field is read here, and any other is refused at install;
//   - stance: a crouched player is noticed at `crouch` of every range, a sprinting one at `sprint`;
//   - noise: a sprint, a strike, a shot, a landing or a named event makes a sound at the player with the row's radius; it fades over `fade`
//     seconds, and a sensing body inside a fresh sound notices its maker;
//   - ambush: a blow on a sensing body (a species with senses) that has not noticed its striker deals `damage` times as
//     much; a body with no senses of its own never notices anyone, so it counts as unaware of a striker who is hidden (in
//     cover) and takes the same; a standing striker in the open lands the plain blow on it;
//   - safe: a creature body inside a safe volume (on one of its layers) is barred (stood back where it was) or pushed out
//     at `push` m/s, after `grace` seconds inside;
//   - talk grace: while a talk line plays for a player, no blow lands on them.
// It also keeps each body's awareness of each player and emits `senses.noticed` (first noticed), `senses.seen` (noticed
// for the species' `alert` seconds) and `senses.lost` (not noticed for its `lose` seconds). What being seen costs is the
// zone's quest rows or script. Nothing is installed for a shard with no `actors/senses` (bodies keep their own senses).
// A shard that declares it carries its stealth here: the older `player/stealth` host stands down on server and page.
import { parse } from 'valibot';
import { Vector3 } from 'three';
import { SensesSchema, type CoverRow, type Senses } from '@wildshard/format/senses';
import type { WorldField } from '@wildshard/format/lookStyle';
import type { SimHost } from '@wildshard/engine/sim';
import { PlaceTagIndex } from '../../../shared/game/shardfile/placeTags';
import { scenePages } from '../../../shared/game/shardfile/scenePages';
import { spawnAbsent } from './declaredSpawnWhen';
import { hostDay } from './declaredClimate';
import { registerInstalled } from './installedSides';
import { bakedWorldField, type WorldFieldSampler } from '../../../shared/game/shardfile/worldFieldSample';

declare module '../../../client/engine/events/maps' {
  interface EventMap {
    /** HOST-AUDIT HA20: a body first notices a player, has noticed them for its alert time, or has lost them. */
    'senses.noticed': { actor: string; player: string };
    'senses.seen': { actor: string; player: string };
    'senses.lost': { actor: string; player: string };
  }
}

type Player = ReturnType<SimHost['nearestPlayer']>;
/** Speeds (m/s) the old hearing bands read: under `STILL` a player is still, past `SPRINT` sprinting. */
export const STILL = 0.4;
export const SPRINT = 5.2;
/** A noticed player stays fresh this long for `seen` (seconds): a brain that asks less often still counts. */
const FRESH = 0.5;

interface Sound { readonly x: number; readonly y: number; readonly z: number; readonly radius: number; readonly fade: number; readonly at: number; readonly player: string }
interface Awareness { first: number; last: number; seen: boolean }

const talking = new WeakMap<SimHost, (player: string) => boolean>();
/** The talk owner tells the senses who is in a talk line (for `talk.grace`). */
export function lendTalking(host: SimHost, inTalk: (player: string) => boolean): void { talking.set(host, inTalk); }

/** What a body's species senses ask of the world. */
export interface WorldSenses {
  readonly rows: Senses;
  /** The range scale a player's stance gives (crouched, sprinting), 1 otherwise. */
  readonly stance: (player: Player) => number;
  /** The notice distance cover gives a player now, or undefined when they are not hidden. */
  readonly cover: (player: Player) => number | undefined;
  /** Whether a fresh sound the player made reaches the point. */
  readonly heard: (player: Player, x: number, y: number, z: number) => boolean;
  /** Record one body's answer about one player (the awareness timers read it). */
  readonly observe: (actor: string, player: string, noticed: boolean) => void;
  /** Whether a body is aware of a player now. */
  readonly aware: (actor: string, player: string) => boolean;
  /** Raise a named event's noise at a point, made by `player`. */
  readonly raise: (event: string, player: string, x: number, y: number, z: number) => void;
}

const worlds = new WeakMap<SimHost, WorldSenses>();
/** The host's world senses, or undefined when its shard declares none. */
export function hostWorldSenses(host: SimHost): WorldSenses | undefined { return worlds.get(host); }

/** How lit a point is, 0 to 1: an interior's own light, else the day's phase (full by day and with no clock). */
const PHASE_LIGHT: Readonly<Record<string, number>> = { night: 0.1, dusk: 0.4, dawn: 0.5, golden: 0.8, day: 1 };
const lights = new WeakMap<SimHost, (x: number, y: number, z: number) => number>();
export function worldLight(host: SimHost, at: Readonly<{ x: number; y: number; z: number }>): number {
  const read = lights.get(host);
  if (read !== undefined) return read(at.x, at.y, at.z);
  return PHASE_LIGHT[hostDay(host)?.dayPhase ?? 'day'] ?? 1;
}

const speedOf = (player: Player): number => Math.hypot(player.velocity.x, player.velocity.z);
const striking = (player: Player): boolean => player.swing.t !== null;

/** The world fields a `field` cover may read: the look's `look.fields` rows and the server's files by hash. */
export interface SensesFields { readonly rows: readonly Readonly<WorldField>[]; readonly assets: ReadonlyMap<string, Uint8Array> }

/** Each world-field cover's sampler, read once; a field the server cannot read is refused by name. */
function coverFields(rows: Senses, fields: SensesFields | undefined): ReadonlyMap<string, WorldFieldSampler> {
  const out = new Map<string, WorldFieldSampler>();
  for (const row of rows.cover ?? []) {
    const ref = row.worldField; if (ref === undefined || out.has(ref.id)) continue;
    const field = fields?.rows.find(entry => entry.id === ref.id), where = `actors/senses cover ${row.id}: world field ${ref.id}`;
    if (field === undefined) throw new Error(`${where} is not declared in look.fields`);
    if (ref.channel >= field.channels) throw new Error(`${where} has no channel ${String(ref.channel)}`);
    if (field.source !== 'bake' || field.file === undefined) throw new Error(`${where} is a ${field.source} field; the server reads only a baked one`);
    const bytes = fields?.assets.get(field.file);
    if (bytes === undefined) throw new Error(`${where}: its baked file ${field.file} is not among the server's files`);
    out.set(ref.id, bakedWorldField(field, bytes));
  }
  return out;
}

/** Install a shard's `actors/senses`; `timers` are each sensing body's species `alert` and `lose` seconds; `fields` the
 *  look's world fields a `field` cover reads. */
export function installWorldSenses(host: SimHost, section: unknown, tagsSection: unknown, pagesSection: unknown,
  timers: ReadonlyMap<string, { readonly alert?: number | undefined; readonly lose?: number | undefined }>, fields?: SensesFields): WorldSenses | undefined {
  if (section === undefined) return undefined;
  const rows = parse(SensesSchema, section), tags = new PlaceTagIndex(tagsSection), pages = scenePages(pagesSection), samplers = coverFields(rows, fields);
  // the bodies whose awareness is kept: a declared species with senses, or any body whose senses have answered
  const sensing = new Set(timers.keys());
  const sounds: Sound[] = [], awareness = new Map<string, Map<string, Awareness>>(), swings = new Map<string, { count: number; shots: number; lands: number }>();
  const inTags = (list: readonly string[], x: number, y: number, z: number): boolean => list.some(tag => tags.volumeAt(tag, x, y, z) !== undefined
    || tags.pointsTagged(tag).some(point => point.radius !== undefined && Math.hypot(point.pose.x - x, point.pose.z - z) <= point.radius));
  const hides = (row: CoverRow, player: Player): boolean => {
    if (player.ridden !== null || player.carried) return false;
    const speed = speedOf(player);
    if (row.except?.includes('sprinting') === true && speed >= SPRINT) return false;
    if (row.except?.includes('striking') === true && striking(player)) return false;
    if (!((row.crouch && player.crouching) || (row.still && speed < STILL))) return false;
    const { x, y, z } = player.position, ref = row.worldField, field = ref === undefined ? undefined : samplers.get(ref.id);
    if (ref !== undefined && (field === undefined || field.at(x, z, ref.channel) < ref.min)) return false;
    return (ref !== undefined && row.tags.length === 0) || inTags(row.tags, x, y, z);
  };
  const noise = (from: string, player: Player): void => {
    for (const row of rows.noise ?? []) if (row.from === from) sounds.push({ x: player.position.x, y: player.position.y, z: player.position.z, radius: row.radius, fade: row.fade, at: host.clock.now, player: player.id });
  };
  const world: WorldSenses = {
    rows,
    stance: player => player.crouching ? rows.stance?.crouch ?? 1 : speedOf(player) >= SPRINT ? rows.stance?.sprint ?? 1 : 1,
    cover: player => {
      let best: number | undefined;
      for (const row of rows.cover ?? []) if (hides(row, player) && (best === undefined || row.notice < best)) best = row.notice;
      return best;
    },
    heard: (player, x, y, z) => sounds.some(sound => sound.player === player.id && Math.hypot(sound.x - x, sound.y - y, sound.z - z)
      <= sound.radius * Math.max(0, 1 - (host.clock.now - sound.at) / Math.max(sound.fade, 1e-6))),
    observe: (actor, player, noticed) => {
      sensing.add(actor);
      if (!noticed) return;
      let seen = awareness.get(actor); if (seen === undefined) { seen = new Map(); awareness.set(actor, seen); }
      const now = host.clock.now, row = seen.get(player);
      if (row === undefined || now - row.last > (timers.get(actor)?.lose ?? FRESH)) {
        seen.set(player, { first: now, last: now, seen: false });
        host.events.emit('senses.noticed', { actor, player });
      } else row.last = now;
    },
    aware: (actor, player) => awareness.get(actor)?.has(player) === true,
    raise: (event, player, x, y, z) => {
      for (const row of rows.noise ?? []) if (row.from === 'event' && row.event === event) sounds.push({ x, y, z, radius: row.radius, fade: row.fade, at: host.clock.now, player });
    },
  };
  worlds.set(host, world);
  // SS3: the senses carry the stealth a `stealth.entry` feature names, its server half included
  registerInstalled(host, 'stealth');
  lights.set(host, (x, y, z) => {
    const inside = pages.interiorAt(x, y, z);
    return inside !== undefined && !inside.light.sun ? Math.min(1, inside.light.intensity) : PHASE_LIGHT[hostDay(host)?.dayPhase ?? 'day'] ?? 1;
  });
  host.scope.onDispose(() => { if (worlds.get(host) === world) worlds.delete(host); });
  // ambush and the talk grace act on blows
  host.events.answer('damage.modify', req => {
    if (req === null) return req;
    if (rows.talk?.grace === true) for (const player of host.players.values()) if (req.target === player.health && talking.get(host)?.(player.id) === true) return null;
    const ambush = rows.ambush, target = (req.target as { readonly id?: unknown }).id;
    if (ambush === undefined || typeof target !== 'string' || !host.entities.has(target) || req.source === 'env') return req;
    // a sensing body is caught off guard when it has not noticed its striker; a body with no senses never notices anyone,
    // so it is caught off guard by a striker who is hidden
    for (const player of host.players.values()) if (req.source === player.health)
      return (sensing.has(target) ? world.aware(target, player.id) : world.cover(player) === undefined) ? req : { ...req, amount: req.amount * ambush.damage };
    return req;
  }, host.scope);
  const last = new Map<string, Vector3>(), inside = new Map<string, number>();
  host.onStep('senses.world', () => {
    const now = host.clock.now;
    // noise from what players do this step
    for (const player of host.players.values()) {
      if (speedOf(player) >= SPRINT) noise('sprint', player);
      // a swing or a shot moves the count; a shot also moves the shot deeds (a shot is heard as a shot, not a strike)
      const count = player.swing.count, shots = player.deeds.shots, lands = player.deeds.lands, was = swings.get(player.id);
      if (was !== undefined && shots !== was.shots) noise('shot', player);
      else if (was !== undefined && count !== was.count) noise('strike', player);
      if (was !== undefined && lands !== was.lands) noise('land', player);
      swings.set(player.id, { count, shots, lands });
    }
    for (let i = sounds.length - 1; i >= 0; i--) { const sound = sounds[i]; if (sound !== undefined && now - sound.at > sound.fade) sounds.splice(i, 1); }
    // the awareness timers
    for (const [actor, seen] of awareness) for (const [player, row] of seen) {
      const timer = timers.get(actor);
      if (now - row.last > (timer?.lose ?? FRESH)) { seen.delete(player); host.events.emit('senses.lost', { actor, player }); continue; }
      if (!row.seen && now - row.first >= (timer?.alert ?? 0)) { row.seen = true; host.events.emit('senses.seen', { actor, player }); }
    }
    // safe volumes bar or push foes
    for (const row of rows.safe ?? []) for (const [id, body] of host.entities) {
      if (!body.alive || spawnAbsent(body)) continue;
      const { x, y, z } = body.position, layer = pages.layerAt(y)?.id;
      const key = `${row.id}\n${id}`;
      if ((row.layers !== undefined && (layer === undefined || !row.layers.includes(layer))) || !inTags(row.tags, x, y, z)) {
        inside.delete(key); (last.get(id) ?? last.set(id, new Vector3()).get(id))?.copy(body.position); continue;
      }
      const since = inside.get(key) ?? now; inside.set(key, since);
      if (now - since < (row.grace ?? 0)) continue;
      const back = last.get(id);
      if (row.mode === 'bar' && back !== undefined) { body.place(back.x, back.z, body.yaw, back.y); body.motor?.resetAt?.(body.position); body.setMotion(body.yaw, 0, 2); }
      else if (row.mode === 'push') {
        const out = back === undefined ? body.yaw + Math.PI : Math.atan2(back.x - x, back.z - z);
        body.setMotion(out, row.push ?? 1, 8);
      }
    }
  });
  return world;
}

/** The species timers each declared spawn's body reads (its species row's `alert` and `lose`). */
export function sensesTimers(species: readonly { readonly id: string; readonly senses?: { readonly alert?: number; readonly lose?: number } | undefined }[],
  spawns: readonly { readonly id: string; readonly species: string }[]): Map<string, { alert?: number; lose?: number }> {
  const bySpecies = new Map(species.map(row => [row.id, row.senses]));
  return new Map(spawns.flatMap(spawn => {
    const senses = bySpecies.get(spawn.species);
    return senses === undefined ? [] : [[spawn.id, { ...(senses.alert === undefined ? {} : { alert: senses.alert }), ...(senses.lose === undefined ? {} : { lose: senses.lose }) }]];
  }));
}
