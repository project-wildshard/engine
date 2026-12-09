import { Vector3 } from 'three';
import * as v from 'valibot';
import type { BrainPoint, StrikeSpec } from '../../../shared/engine/ai/strikes';
import { ProjectileSlots, projectileFlightStep, type FlightSlot } from '../../../shared/engine/combat/projectileFlight';
import { CHUNK_HALF } from '../../../shared/engine/core/config';
import { sweepBall, worldHit } from '../../../shared/engine/physics/query';
import type { SimHost, SimStateAdapter, SimValue } from '../sim';

const SLOT_COUNT = 128;
const LIFETIME = 30;
const finite = v.pipe(v.number(), v.finite());
const vector = v.tuple([finite, finite, finite]);
const savedFlight = v.strictObject({
  source: v.string(), strike: v.string(), at: vector, velocity: vector,
  age: v.pipe(finite, v.minValue(0), v.maxValue(LIFETIME)),
  // HOST-AUDIT HA14: the player a reflected flight now flies for; absent on one still the creature's
  by: v.exactOptional(v.string()),
});
const Saved = v.pipe(v.array(v.nullable(savedFlight)), v.length(SLOT_COUNT));
interface Identity { source: string; spec: StrikeSpec | null; by: string | null }

const asTuple = ({ x, y, z }: Vector3): [number, number, number] => [x, y, z];

export function validateStrikeProjectile(projectile: NonNullable<StrikeSpec['projectile']>): void {
  if (![projectile.speed, projectile.gravity, projectile.radius].every(Number.isFinite)
    || projectile.speed <= 0 || projectile.gravity < 0 || projectile.radius <= 0) {
    throw new Error('Invalid strike projectile');
  }
}

/** A flight belongs to its strike and a slot in the sim, with no replicated actor. */
export class StrikeProjectiles implements SimStateAdapter {
  private readonly pool: ProjectileSlots<Identity>;
  private readonly host: SimHost;
  private readonly resolve: (source: string, strike: string) => StrikeSpec | undefined;
  private readonly contactPoint = new Vector3();
  private readonly direction = new Vector3();
  constructor(host: SimHost, resolve: (source: string, strike: string) => StrikeSpec | undefined) {
    this.host = host;
    this.resolve = resolve;
    this.pool = new ProjectileSlots<Identity>(SLOT_COUNT, () => ({ source: '', spec: null, by: null }), {
      substeps: 1, extent: CHUNK_HALF, floor: -CHUNK_HALF, lifetime: LIFETIME,
      integrate: (slot, dt) => {
        const projectile = slot.spec?.projectile;
        if (projectile === undefined) throw new Error('Missing active strike flight');
        projectileFlightStep(slot.pos, slot.vel, dt, { gravity: projectile.gravity, drag: 0, windCoupling: 0 });
      },
      contact: (slot, previous) => this.contact(slot, previous),
    });
  }
  launch(source: string, spec: StrikeSpec, from: Readonly<Vector3>, at: BrainPoint): void {
    const projectile = spec.projectile;
    if (projectile === undefined) throw new Error('Missing strike flight definition');
    const slot = this.pool.take();
    slot.source = source;
    slot.spec = spec;
    slot.by = null;
    slot.pos.copy(from);
    slot.vel.set(at.x, at.y, at.z).sub(from).normalize().multiplyScalar(projectile.speed);
    const { x, y, z } = from, dir = this.direction.copy(slot.vel).normalize();
    this.host.events.emit('strike.flight', { source, at: { x, y, z }, dir: { x: dir.x, y: dir.y, z: dir.z }, speed: projectile.speed, gravity: projectile.gravity });
  }
  step(dt: number): void { this.pool.step(dt); }
  removeSource(source: string): void {
    for (const slot of this.pool.slots) {
      if (slot.source === source && slot.by === null) { slot.active = false; slot.spec = null; }
    }
  }
  /**
   * HOST-AUDIT HA14: a `reflects` blow turns back each `reflectable` flight in its lane (from `origin` along `direction`, out
   * to `range`, `width` across) at its causer, at its own speed; it then flies for `by` and meets creatures, not players.
   * Returns how many it turned.
   */
  reflect(origin: Readonly<Vector3>, direction: Readonly<Vector3>, range: number, width: number, by: string): number {
    let turned = 0;
    for (const slot of this.pool.slots) {
      const projectile = slot.spec?.projectile;
      if (!slot.active || slot.spec?.reflectable !== true || projectile === undefined || slot.by !== null) continue;
      this.contactPoint.copy(slot.pos).sub(origin);
      const along = this.contactPoint.dot(direction), lateral = this.contactPoint.addScaledVector(direction, -along).length();
      if (along < 0 || along > range + projectile.radius || lateral > width / 2 + projectile.radius) continue;
      const causer = this.host.entities.get(slot.source), speed = slot.vel.length();
      if (causer === undefined) slot.vel.multiplyScalar(-1);
      else slot.vel.set(causer.position.x, causer.position.y + causer.dims.bodyY * causer.scale, causer.position.z).sub(slot.pos).normalize().multiplyScalar(speed);
      slot.by = by; turned++;
    }
    return turned;
  }
  private contact(slot: FlightSlot<Identity>, previous: Vector3): boolean {
    const { host } = this, spec = slot.spec, projectile = spec?.projectile;
    if (projectile === undefined || spec === null) return true;
    if (slot.by !== null) return this.reflected(slot, previous, spec, projectile.radius);
    const world = worldHit(host.physics, previous, slot.pos, projectile.radius);
    const playerHit = sweepBall(host.physics, previous, slot.pos, projectile.radius, ['PLAYER'], undefined, 'CREATURE');
    if (playerHit === null || (world !== null && world.distance <= playerHit.distance)) return world !== null;
    const victim = typeof playerHit.owner === 'string' ? host.players.get(playerHit.owner) : undefined;
    if (victim === undefined || host.parked.has(victim.id) || !victim.health.alive) return world !== null;
    const source = host.entities.get(slot.source);
    if (source === undefined) return true;
    this.contactPoint.copy(playerHit.point);
    this.direction.copy(slot.vel).normalize();
    host.combat.hit({ source: source.combatActor(), sourceTags: spec.tags, target: victim.health, amount: spec.damage,
      point: this.contactPoint, dir: this.direction, from: previous, moveId: spec.id,
      cause: { kind: source.kind, label: source.label },
      ...(spec.knockbackDistance === undefined ? {} : { shoveDistance: spec.knockbackDistance }),
    });
    return true;
  }
  /** A turned flight meets the first creature on its way, for the player who turned it. */
  private reflected(slot: FlightSlot<Identity>, previous: Vector3, spec: StrikeSpec, radius: number): boolean {
    const { host } = this, player = slot.by === null ? undefined : host.players.get(slot.by);
    const world = worldHit(host.physics, previous, slot.pos, radius);
    const struck = sweepBall(host.physics, previous, slot.pos, radius, ['CREATURE'], undefined, 'PLAYER');
    if (struck === null || (world !== null && world.distance <= struck.distance)) return world !== null;
    const body = typeof struck.owner === 'string' ? host.entities.get(struck.owner) : undefined;
    if (body === undefined || !body.alive || player === undefined) return true;
    this.contactPoint.copy(struck.point); this.direction.copy(slot.vel).normalize();
    host.combat.hit({ source: player.health, sourceTags: [...spec.tags, 'actor.player'], target: body.combatActor(), amount: spec.damage,
      point: this.contactPoint, dir: this.direction, from: previous, moveId: spec.id });
    return true;
  }
  snapshot(): SimValue {
    return this.pool.slots.map(slot => slot.active && slot.spec !== null ?
      { source: slot.source, strike: slot.spec.id, at: asTuple(slot.pos), velocity: asTuple(slot.vel), age: slot.age, ...(slot.by === null ? {} : { by: slot.by }) } : null);
  }
  restore(value: SimValue): void {
    const rows = v.parse(Saved, value).map(row => {
      if (row === null) return null;
      const spec = this.resolve(row.source, row.strike);
      if (spec?.projectile === undefined) throw new Error('Incompatible saved strike flight');
      return { row, spec };
    });
    for (const [index, slot] of this.pool.slots.entries()) {
      const saved = rows[index];
      if (saved === undefined || saved === null) { slot.active = false; slot.spec = null; slot.by = null; continue; }
      const { row, spec } = saved;
      slot.source = row.source; slot.spec = spec; slot.age = row.age; slot.by = row.by ?? null;
      slot.pos.set(...row.at); slot.vel.set(...row.velocity); slot.active = true;
    }
  }
}
