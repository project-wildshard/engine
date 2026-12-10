// oxlint-disable-next-line import/no-nodejs-modules -- The room consumes the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { ItemRuntime, type ItemAttack, type ItemPorts, type ItemTarget } from '../src/shared/engine/combat/items';
import { EffectService } from '../src/shared/engine/combat/effects/EffectService';
import type { EffectDef } from '../src/shared/engine/combat/effects/types';
import type { Actor } from '../src/shared/engine/combat/pipeline';
import { declaredTimedEffects } from '../src/shared/game/systems/effects/timedEffects';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createSimHost } from '../src/server/engine/sim';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { installStrikeEffects } from '../src/server/game/shardfile/strikeEffects';
import { installStatusEffects } from '../src/server/game/shardfile/statusEffects';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA14 (HD38): a strike's timed `effects` go on what it lands on, through the authority's status owner, each
// for its own seconds and with its chance rolled on the owner's seeded draw; a page (no status port) puts none on.

const actor = (id: string): Actor => ({ id, alive: true, attributes: {} }) as unknown as Actor;
function swing(effects: ItemAttack['effects'], ports: Pick<ItemPorts, 'hitEffects'>): { applied: unknown[] } {
  const me = actor('me'), foe = actor('foe'), applied: unknown[] = [];
  const target = { actor: foe, position: new Vector3(0, 1, -1), aimPoint: new Vector3(0, 1, -1), reach: 0.5, hittable: () => true, hurt: () => undefined, target: { kind: 'foe' } } as unknown as ItemTarget;
  const attack: ItemAttack = { id: 'cut', damage: 5, cooldown: 0.1, range: 3, width: 1, tags: [], effect: null, ...(effects === undefined ? {} : { effects }) };
  const item = new ItemRuntime({ id: 'blade', kind: 'weapon', light: attack, heavy: attack, charge: 0.5 }, {
    actor: me, combat: { hit: () => ({ killed: false }) } as unknown as ItemPorts['combat'], targets: () => [target], hook: null,
    effect: () => undefined, ...(ports.hitEffects === undefined ? {} : { hitEffects: { roll: ports.hitEffects.roll, apply: (to, effect, from, seconds) => { applied.push([to.id, effect, from.id, seconds]); } } }) });
  item.queue(1, { origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 0, z: -1 } }); item.step(0, 1 / 60);
  return { applied };
}

test('a landed blow puts on its timed effects: its seconds, its chance on the seeded draw, and none on a page', () => {
  const effects = [{ effect: 'effect.bleed', seconds: 4 }, { effect: 'effect.slow', chance: 0.5 }, { effect: 'effect.daze', chance: 0.2 }];
  const draws = [0.4, 0.3];
  expect(swing(effects, { hitEffects: { apply: () => undefined, roll: () => draws.shift() ?? 1 } }).applied)
    .toEqual([['foe', 'effect.bleed', 'me', 4], ['foe', 'effect.slow', 'me', undefined]]); // 0.4 < 0.5 lands; 0.3 is not under 0.2
  expect(swing(effects, {}).applied).toEqual([]);
});

test('a timed effect put on again renews, extends or adds a stack, as its row says', () => {
  const def = (id: `effect.${string}`, refresh: NonNullable<EffectDef['refresh']>): EffectDef => ({ id, tags: [], kind: 'timed', duration: 4, modifiers: [], stacking: { max: 3 }, refresh });
  const service = new EffectService([def('effect.renew', 'renew'), def('effect.extend', 'extend'), def('effect.add', 'add')]), target = { attributes: {} };
  const ids = ['effect.renew', 'effect.extend', 'effect.add'] as const;
  for (const id of ids) service.apply(target, id);
  service.update(1);
  for (const id of ids) service.apply(target, id);
  const of = (id: string) => service.active(target).find(row => row.def.id === id);
  expect([of('effect.renew')?.remaining, of('effect.renew')?.stacks]).toEqual([4, 1]);
  expect([of('effect.extend')?.remaining, of('effect.extend')?.stacks]).toEqual([7, 1]);
  expect([of('effect.add')?.remaining, of('effect.add')?.stacks]).toEqual([4, 2]);
});

test('a shard\'s timed economy effects become the status owner\'s rows; a health tick is its periodic damage', () => {
  const economy = { effects: [
    { id: 'effect.bleed', kind: 'timed', seconds: 6, tick: { every: 1, attr: 'health', value: -3 }, refresh: 'add', tags: ['status.bleed'], modifiers: [], stacking: { max: 3 } },
    { id: 'effect.haste', kind: 'timed', seconds: 5, refresh: 'renew', tags: [], modifiers: [{ attr: 'speed', op: 'mul', value: 1.2 }], stacking: 'none' },
    { id: 'effect.charm', kind: 'permanent', tags: [], modifiers: [], stacking: 'none' },
  ] };
  const defs = declaredTimedEffects({ rows: { loot: [{ economy }] } } as never);
  expect(defs).toEqual([
    { id: 'effect.bleed', tags: ['status.bleed'], kind: 'timed', duration: 6, modifiers: [], stacking: { max: 3 }, refresh: 'add', period: 1, tickDamage: 3 },
    { id: 'effect.haste', tags: [], kind: 'timed', duration: 5, modifiers: [{ attr: 'speed', op: 'mul', value: 1.2 }], stacking: 'none', refresh: 'renew' },
  ]);
});

test('a creature strike\'s timed effects go on the player it lands on, through the room\'s status owner', async () => {
  const host = createSimHost(SIM_LEVEL, { rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    const economy = { effects: [{ id: 'effect.venom', kind: 'timed', seconds: 5, tick: { every: 1, attr: 'health', value: -2 }, refresh: 'renew', tags: ['status.venom'], modifiers: [], stacking: 'none' }] };
    installStrikeEffects(host, { rows: { strikes: [{ id: 'bite', effects: [{ effect: 'effect.venom', seconds: 3 }] }, { id: 'swipe' }], loot: [{ economy }] } } as never);
    const lead = leadPlayer(host), body = [...host.entities.values()][0];
    if (body === undefined) throw new Error('Missing creature');
    const blow = (moveId: string): void => { host.combat.hit({ source: body.combatActor(), sourceTags: ['dmg.melee'], target: lead.health, amount: 1, point: lead.position.clone(), dir: new Vector3(0, 0, 1), moveId }); };
    blow('swipe'); host.step();
    expect(installStatusEffects(host).active(lead.health)).toEqual([]);
    blow('bite'); host.step();
    expect(installStatusEffects(host).active(lead.health).map(row => [row.def.id, Math.round(row.remaining)])).toEqual([['effect.venom', 3]]);
  } finally { host.dispose(); }
});

test('a heal tick and another attribute\'s tick run on the room\'s status owner, per stack, a heal to at most max health', async () => {
  const economy = { effects: [
    { id: 'effect.mend', kind: 'timed', seconds: 3, tick: { every: 1, attr: 'health', value: 4 }, refresh: 'renew', tags: [], modifiers: [], stacking: 'none' },
    { id: 'effect.wind', kind: 'timed', seconds: 2, tick: { every: 1, attr: 'stamina', value: 5 }, refresh: 'add', tags: [], modifiers: [{ attr: 'stamina', op: 'mul', value: 2 }], stacking: { max: 2 } },
  ] };
  const defs = declaredTimedEffects({ rows: { loot: [{ economy }] } } as never);
  expect(defs.map(row => [row.id, row.tickDamage, row.tickChange])).toEqual([['effect.mend', undefined, { attr: 'health', value: 4 }], ['effect.wind', undefined, { attr: 'stamina', value: 5 }]]);
  const host = createSimHost(SIM_LEVEL, { rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    const status = installStatusEffects(host), lead = leadPlayer(host), health = lead.health;
    status.declare(defs);
    health.attributes.health = 90; health.attributes['stamina'] = 10;
    status.apply(health, 'effect.mend', health); status.apply(health, 'effect.wind', health); status.apply(health, 'effect.wind', health);
    for (let tick = 0; tick < 65; tick++) host.step();
    // one second: +4 health; two stacks of +5 stamina on a base of 10, doubled twice by the stacked modifier
    expect(health.attributes.health).toBe(94);
    expect(health.attributes['stamina']).toBe((10 + 10) * 4);
    for (let tick = 0; tick < 200; tick++) host.step();
    expect(health.attributes.health, 'a heal stops at max health').toBe(100);
    expect(health.attributes['stamina'], 'the base keeps the ticks once the modifier ends').toBe(30);
  } finally { host.dispose(); }
});
