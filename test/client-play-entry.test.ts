// HOST-AUDIT HA20 (lane ha20): `play.entry`, the generic successor of `stealth.entry`. With the senses carrying stealth the
// old entry only attached the night to the play's animals, entered the ride and told the herd and the ride where a shot
// landed. The new row does the same, in the same order, with no stealth, bow, melee or frame; a night case included.
import { expect, test, vi } from 'vitest';
import { Vector3 } from 'three';
import { Scope } from '../src/shared/engine/app/scope';
import { App } from '../src/client/engine/app/app';
import type { Player } from '../src/client/engine/player/Player';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardRuntime } from '../src/shared/game/shard/runtime';
import type { ShardContext } from '../src/client/game/shard/context';
import type { TimedEncounters } from '../src/client/game/boss/timedEncounters';
import type { AdmittedFeatureRow } from '../src/client/game/shardfile/clientPlan';
import type { HeldClaims, HeldSlotKit } from '../src/client/game/loadout/claims';
import { pageAir } from '../src/client/game/population/pageAir';
import { publishEntryOwner } from '../src/shared/game/shardfile/entryOwners';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';

const log = vi.hoisted((): string[] => []);
vi.mock('../src/client/game/riding/client', async () => {
  const { publishEntryOwner: publish } = await import('../src/shared/game/shardfile/entryOwners');
  return { enterClientRiding: (ctx: ShardContext, claims: unknown): unknown => {
    const riding = { noteShot: (x: number, z: number): void => { log.push(`ride:${x}:${z}`); } };
    log.push(`enter:${claims === undefined ? 'none' : 'claims'}`); publish(ctx.scope, 'riding-play', 'orchard.mount', riding as never); return riding;
  } };
});
vi.mock('../src/shared/game/population/wildlifeOwner', () => {
  const wildlife = { disturb: (x: number, z: number): void => { log.push(`disturb:${x}:${z}`); } };
  return { clientWildlifeState: (): unknown => ({ wildlife }) };
});

const senses = {version: 1, cover: [{id: 'tall', kind: 'field', tags: [], notice: 0, crouch: true, still: false, worldField: {id: 'grass', channel: 0, min: 0.5}}], ambush: {damage: 2, crit: 0}};
const product = (sections: [string, unknown][]): ReturnType<typeof createShardFolder> => createShardFolder({slug: 'orchard', revision: 1,
  shardfile: emptyShardfile({slug: 'orchard', name: 'Orchard', author: 'Test', revision: 1, seed: 1}),
  sections: new Map<string, unknown>(sections), files: new Map(), read: () => Promise.reject(new Error('no file read'))});
const stealthRow: Extract<ClientFeatureRow, {kind: 'stealth.entry'}> = {
  kind: 'stealth.entry', owner: 'orchard.stealth', claims: 'orchard.claims', riding: 'orchard.mount', night: 'orchard.night',
  bow: 'reed-bow', melee: 'staff', impactExclusion: 4.5, debugRiding: 'orchard.ride',
  frame: {id: 'orchard.stealth', after: ['orchard.wildlife'], before: ['engine.creatures.update']},
};
const playRow: Extract<ClientFeatureRow, {kind: 'play.entry'}> = { kind: 'play.entry', claims: 'orchard.claims', ride: 'orchard.mount',
  animals: ['orchard.night'], landing: { exclusion: 4.5 }, debug: 'orchard.ride' };

/** Install one entry row on a page with the senses, a night owner and its claims, then fire, land and run; the log. */
async function play(row: ClientFeatureRow): Promise<string[]> {
  log.length = 0;
  const { CLIENT_FEATURES } = await import('../src/client/game/shardfile/clientPlan');
  const scope = new Scope('play-entry'), app = new App(), animals = { id: 'animals' };
  const player = legacyDouble<Player>({position: new Vector3(2, 0, 3)});
  const runtime = legacyDouble<ShardRuntime>({world: legacyDouble<NonNullable<ShardRuntime['world']>>({player}),
    play: legacyDouble<NonNullable<ShardRuntime['play']>>({animals: animals as never})});
  const kit = legacyDouble<HeldSlotKit>({});
  publishEntryOwner(scope, 'claims', 'orchard.claims', legacyDouble<HeldClaims>({pageKit() { return kit; }}));
  publishEntryOwner(scope, 'timed-encounters', 'orchard.night', legacyDouble<TimedEncounters>({attach(seen: unknown) { log.push(`night:${seen === animals ? 'animals' : 'other'}`); }}));
  const ctx = legacyDouble<ShardContext>({scope, app, product: product([['actors/senses', senses]]), game: legacyDouble<ShardContext['game']>({runtime}),
    debug: legacyDouble<ShardContext['debug']>({expose(name: string, value: unknown) { log.push(`debug:${name}:${value === undefined ? 'none' : 'ride'}`); }}),
    on(name, handler, options) { app.events.on(name, handler, scope, options); }, system() { log.push('frame'); }});
  const lastShot = pageAir.lastShotT;
  try {
    const feature = CLIENT_FEATURES[row.kind as AdmittedFeatureRow['kind']];
    expect(feature).toMatchObject({phase: 'prepare-play', rank: 0, lifetime: 'entered'});
    await feature.install(ctx, row as never, scope);
    app.events.emit('weapon.fired', {id: 'weapon.reed'}); app.events.flush('update');
    log.push(`clock:${pageAir.lastShotT === app.clock.now}`);
    for (const x of [6.499, 6.5, 7]) { app.events.emit('weapon.impact', {id: 'weapon.reed', surface: 'ground', point: new Vector3(x, 0, 3)}); app.events.flush('update'); }
    return [...log];
  } finally { scope.dispose(); pageAir.lastShotT = lastShot; }
}

test('HA20: the play entry does what the senses shard\'s stealth entry did, in its order, the night included', async () => {
  const old = await play(stealthRow), now = await play(playRow);
  expect(old).toEqual(['night:animals', 'enter:claims', 'debug:orchard.ride:ride', 'clock:true', 'disturb:6.5:3', 'ride:6.5:3', 'disturb:7:3', 'ride:7:3']);
  expect(now).toEqual(old);
});

test('HA20: a play entry needs no stealth rows, and a plan naming both entries is refused', async () => {
  const { admitClientPlan } = await import('../src/client/game/shardfile/clientPlan');
  expect(() => admitClientPlan({version: 1, features: [playRow]}, product([]))).not.toThrow();
  expect(() => admitClientPlan({version: 1, features: [stealthRow, playRow]}, product([['actors/senses', senses]]))).toThrow('both enter the ride');
});
