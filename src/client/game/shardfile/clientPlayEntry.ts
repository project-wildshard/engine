/** HOST-AUDIT HA20: the play's entry (G677's entered night, ride and weapon bindings, once `stealth.entry`, now deleted:
 *  the senses carry stealth). */
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardContext } from '../shard/context';
import { clientWildlifeState } from '../../../shared/game/population/wildlifeOwner';
import { pageAir } from '../population/pageAir';
import { enterClientRiding, type PageRidingView } from '../riding/client';
import { entryOwner, presentEntryOwner } from '../../../shared/game/shardfile/entryOwners';

type PlayRows = Extract<ClientFeatureRow, {kind: 'play.entry'}>;

/** A shot's landing scares the herd and the mount unless it lands at the shooter's feet. */
function impact(exclusion: number, player: {readonly position: {readonly x: number; readonly z: number}},
  population: {readonly disturb: (x: number, z: number) => void}, riding: PageRidingView, point: {readonly x: number; readonly z: number}): void {
  if (Math.hypot(point.x - player.position.x, point.z - player.position.z) < exclusion) return;
  population.disturb(point.x, point.z); riding.noteShot(point.x, point.z);
}
/** A shot's clock for the wild senses, and its landing for the herd and the ride. */
function bindShotReactions(ctx: ShardContext, exclusion: number, player: {readonly position: {readonly x: number; readonly z: number}},
  population: {readonly disturb: (x: number, z: number) => void}, riding: PageRidingView, valid: () => void): void {
  ctx.on('weapon.fired', () => { valid(); pageAir.lastShotT = ctx.app.clock.now; });
  ctx.on('weapon.impact', ({point}) => { valid(); impact(exclusion, player, population, riding, point); });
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
