/** G677: the original entered stealth, mounted and weapon bindings as rows. */
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardContext } from '../shard/context';
import type { HeldSlotKit } from '../loadout/claims';
import { clientWildlifeState } from '../../../shared/game/population/wildlifeOwner';
import { pageAir } from '../population/pageAir';
import { enterClientRiding, type PageRidingView } from '../riding/client';
import { StealthController } from '../stealth/controller';
import { entryOwner, presentEntryOwner, publishEntryOwner } from '../../../shared/game/shardfile/entryOwners';
import { StealthRowsSchema } from '@wildshard/format/stealth';
import { parse } from 'valibot';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';

type EntryRows = Extract<ClientFeatureRow, {kind: 'stealth.entry'}>;
type PlayRows = Extract<ClientFeatureRow, {kind: 'play.entry'}>;

/** HOST-AUDIT HA20: a shard that declares `actors/senses` hides and ambushes there, so this entry builds no stealth
 *  controller, meter, crouch law or sneak multiplier; it still attaches the night, enters riding and tells the herd and
 *  the mount of a shot, which are not stealth. */
export function sensesCarryStealth(ctx: Pick<ShardContext, 'product'>): boolean { return ctx.product.has('actors/senses'); }

/** Reserve at world admission, before the original post-kit controller binds. */
export function prepareClientStealthEntry(ctx: ShardContext): void {
  if (sensesCarryStealth(ctx)) return;
  const rows = parse(StealthRowsSchema, ctx.product.section('player/stealth'));
  ReturnProgram.prepareMemory(rows.program, ctx.scope);
}

/** Keep the original multiplier receiver and shot/impact order. No replacement
 * weapon, creature roster, mount, clock or persistence owner is constructed. */
export function bindStealthWeapons(ctx: ShardContext, row: EntryRows, stealth: StealthController | null,
  kit: HeldSlotKit, populationOwner: ReturnType<typeof clientWildlifeState>, riding: PageRidingView): void {
  const runtime = ctx.game.runtime, player = runtime?.world?.player, scope = ctx.scope;
  const population = populationOwner.wildlife;
  if (runtime === undefined || player === undefined || population === null) throw new Error('Stealth weapons require their original player and population');
  const valid = (): void => {
    if (scope.disposed || scope.disposing || ctx.scope !== scope || ctx.game.runtime !== runtime || runtime.world?.player !== player
      || (stealth !== null && entryOwner(scope, 'stealth', row.owner) !== stealth) || entryOwner(scope, 'riding-play', row.riding) !== riding
      || populationOwner.wildlife !== population || entryOwner(scope, 'claims', row.claims).pageKit(ctx) !== kit) throw new Error('Stealth weapon owner left or changed');
  };
  valid();
  if (stealth === null) { bindShotReactions(ctx, row.impactExclusion, player, population, riding, valid); return; }
  const bow = kit.bow(row.bow), previous = bow.damageMultiplier;
  const multiplier: NonNullable<typeof previous> = hit => { valid(); return (previous?.(hit) ?? 1) * stealth.sneakMultiplier(); };
  bow.damageMultiplier = multiplier;
  scope.onDispose(() => { if (bow.damageMultiplier === multiplier) bow.damageMultiplier = previous; });
  ctx.on('weapon.fired', () => {
    valid(); stealth.noteShot(); kit.polearm(row.melee).damageScale = stealth.sneakMultiplier(); pageAir.lastShotT = ctx.app.clock.now;
  });
  ctx.on('weapon.impact', ({point}) => { valid(); impact(row.impactExclusion, player, population, riding, point); });
  ctx.system({id: row.frame.id, phase: 'update', after: [...row.frame.after], before: [...row.frame.before], run: (dt, time) => {
    valid(); stealth.updateSources(dt, time, {population, riding, kit, grass: pageAir});
  }});
}

/** A shot's landing scares the herd and the mount unless it lands at the shooter's feet. */
function impact(exclusion: number, player: {readonly position: {readonly x: number; readonly z: number}},
  population: {readonly disturb: (x: number, z: number) => void}, riding: PageRidingView, point: {readonly x: number; readonly z: number}): void {
  if (Math.hypot(point.x - player.position.x, point.z - player.position.z) < exclusion) return;
  population.disturb(point.x, point.z); riding.noteShot(point.x, point.z);
}
/** With the senses carrying stealth: only the shot's clock for the wild senses and its landing for the herd and mount. */
function bindShotReactions(ctx: ShardContext, exclusion: number, player: {readonly position: {readonly x: number; readonly z: number}},
  population: {readonly disturb: (x: number, z: number) => void}, riding: PageRidingView, valid: () => void): void {
  ctx.on('weapon.fired', () => { valid(); pageAir.lastShotT = ctx.app.clock.now; });
  ctx.on('weapon.impact', ({point}) => { valid(); impact(exclusion, player, population, riding, point); });
}

/** Attach night actors, construct stealth, enter riding and bind the original
 * bow in their existing order, after native animals and equipment are ready. */
export function installClientStealthEntry(ctx: ShardContext, row: EntryRows): void {
  const runtime = ctx.game.runtime, world = runtime?.world, play = runtime?.play;
  if (ctx.scope.disposed || ctx.scope.disposing || runtime === undefined || world === undefined || world === null || play === undefined || play === null)
    throw new Error('Stealth entry requires its live world and play owners');
  const night = entryOwner(ctx.scope, 'timed-encounters', row.night), claims = entryOwner(ctx.scope, 'claims', row.claims);
  const kit = claims.pageKit(ctx), population = clientWildlifeState(ctx);
  if (kit === null || population.wildlife === null || presentEntryOwner(ctx.scope, 'stealth', row.owner) !== null
    || presentEntryOwner(ctx.scope, 'riding-play', row.riding) !== null) throw new Error('Stealth entry requires its unbound original owners');
  ctx.scope.run(() => {
    night.attach(play.animals);
    // Codex HA20 r1: a senses shard need not keep its player/stealth rows; only the old controller reads them
    const stealth = sensesCarryStealth(ctx) ? null : new StealthController(ctx, world.player, ctx.product.section('player/stealth'));
    const riding = enterClientRiding(ctx, claims);
    if (entryOwner(ctx.scope, 'riding-play', row.riding) !== riding) throw new Error('Stealth entry requires its original riding publication');
    if (row.debugRiding !== undefined) ctx.debug.expose(row.debugRiding, riding);
    if (stealth !== null) publishEntryOwner(ctx.scope, 'stealth', row.owner, stealth);
    bindStealthWeapons(ctx, row, stealth, kit, population, riding);
  });
}

/** HOST-AUDIT HA20: `play.entry`, the generic successor of `stealth.entry`: what that entry still did once the senses carried
 *  stealth, in its order. The timed owners take the play's animals, the ride is entered with the claims' kit (and exposed),
 *  a fired shot tells the wild air its time, and a shot landing past the exclusion tells the herd and the ride. */
export function installClientPlayEntry(ctx: ShardContext, row: PlayRows): void {
  const runtime = ctx.game.runtime, world = runtime?.world, play = runtime?.play, scope = ctx.scope;
  if (scope.disposed || scope.disposing || runtime === undefined || world === undefined || world === null || play === undefined || play === null)
    throw new Error('Play entry requires its live world and play owners');
  const timed = row.animals.map(owner => entryOwner(scope, 'timed-encounters', owner)), claims = entryOwner(scope, 'claims', row.claims);
  const kit = claims.pageKit(ctx), populationOwner = clientWildlifeState(ctx), player = world.player;
  if (kit === null || populationOwner.wildlife === null || presentEntryOwner(scope, 'riding-play', row.ride) !== null) throw new Error('Play entry requires its unbound original owners');
  scope.run(() => {
    for (const night of timed) night.attach(play.animals);
    const riding = enterClientRiding(ctx, claims);
    if (entryOwner(scope, 'riding-play', row.ride) !== riding) throw new Error('Play entry requires its ride publication');
    if (row.debug !== undefined) ctx.debug.expose(row.debug, riding);
    const population = populationOwner.wildlife;
    if (population === null) throw new Error('Play entry requires its original population');
    const valid = (): void => {
      if (scope.disposed || scope.disposing || ctx.scope !== scope || ctx.game.runtime !== runtime || runtime.world?.player !== player
        || entryOwner(scope, 'riding-play', row.ride) !== riding || populationOwner.wildlife !== population
        || entryOwner(scope, 'claims', row.claims).pageKit(ctx) !== kit) throw new Error('Play entry owner left or changed');
    };
    valid();
    bindShotReactions(ctx, row.landing.exclusion, player, population, riding, valid);
  });
}
