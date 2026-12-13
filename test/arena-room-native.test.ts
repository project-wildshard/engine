// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { beforeAll,expect,test } from 'vitest';
import { brainFields,brainProgramErrors } from '@wildshard/format/encounterBrain';
import { createSimHost,type SimCommand,type SimHost } from '../src/server/engine/sim';
import type { PlayerSim } from '../src/server/engine/sim/playerSim';
import { restoreSimHost } from '../src/server/engine/sim/restore';
import type { ArenaRoomDoorRows } from '../src/server/game/boss/arenaRoomDoors';
import { loadRapier,type Rapier } from '../src/shared/engine/physics/rapier';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { CENTRE,LEVEL,fightRows,kingModule,kingRoom,pinned,portalOf,portalRows } from './fixtures/king-brain-room';

// Row 2 of the boss lane: the Golden King's real rows, in a real room on a real host, for bots. The sim level is flat at
// y = 0 and small, so the room comes down to it: the same fight, moved. HOST-AUDIT HA18 (ship-146): the room runs as
// its brain encounter (`installArenaBrain`, fixtures/king-brain-room.ts), the only fight a room has since its own went.
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 };
const tick = (host: SimHost, count = 1): void => { for (let i = 0; i < count; i++) host.step(new Map([...host.players.keys()].map(id => [id, still]))); };
function until(host: SimHost, done: () => boolean, limit = 2400): void {
  for (let i = 0; i < limit && !done(); i++) tick(host);
  expect(done()).toBe(true);
}
function roomHost(host: SimHost, portal?: ArenaRoomDoorRows, record?: { defeated: boolean; rewardTaken: boolean; kills: number }): ReturnType<typeof kingRoom> {
  return kingRoom(host, { ...(portal === undefined ? {} : { portal }), ...(record === undefined ? {} : { record }) });
}
function bots(): { host: SimHost; lead: PlayerSim; bot: PlayerSim } {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  lead.position.set(0, 0, 40);
  return { host, lead, bot: host.addPlayer('bot:1', { x: CENTRE.x + 2, y: 0, z: CENTRE.z }) };
}
const inside = (player: PlayerSim, x: number, z: number): void => { player.position.set(x, 0, z); player.motor.resetAt(player.position); };
const fall = (host: SimHost, target: PlayerSim): void => {
  host.combat.hit({ source: 'env', sourceTags: ['creature.boar'], target: target.health, amount: 100000, point: target.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
};

test('the King wakes for a bot in the chamber while the lead stands outside, and his blows find that bot', () => {
  const { host, lead, bot } = bots(), fight = roomHost(host);
  try {
    expect(fight.boss.state).toBe('armed');
    until(host, () => fight.boss.state === 'fight');
    expect(fight.seal.at(-1)).toBe(true);
    expect(fight.party.nearest(new Vector3()).id).toBe(bot.id);
    until(host, () => bot.health.attributes.health < bot.health.attributes.maxHealth, 3600);
    expect(lead.health.attributes.health).toBe(lead.health.attributes.maxHealth);
  } finally { host.dispose(); }
});

test('J104: two engaged at the start make his hits count for less, the row keeps one number', () => {
  const { host, lead, bot } = bots(), fight = roomHost(host);
  try {
    inside(lead, CENTRE.x - 2, CENTRE.z);
    until(host, () => fight.boss.state === 'fight');
    const actor = fight.fight.body(); if (actor === null) throw new Error('No King');
    expect(fight.party.engaged).toBe(2);
    const before = actor.hp;
    host.combat.hit({ source: 'env', sourceTags: ['actor.player'], target: actor.combatActor(), amount: 35, point: actor.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
    // The body's own rule, then the curve: the row's armour takes its share of the hit before the players divide it.
    expect(before - actor.hp).toBeCloseTo(Math.round(35 * fight.fight.brain.damageMul(actor, actor.position)) / 1.75, 0);
    expect(bot.health.alive).toBe(true);
  } finally { host.dispose(); }
});

test('J107: a bot that falls goes back alone, the door lets it in again and the fight keeps its progress, through a save', () => {
  const { host, lead, bot } = bots(), fight = roomHost(host);
  try {
    inside(lead, CENTRE.x - 2, CENTRE.z);
    until(host, () => fight.boss.state === 'fight');
    const actor = fight.fight.body(); if (actor === null) throw new Error('No King');
    actor.hp = actor.maxHp * 0.8;
    fall(host, bot); tick(host, 2);
    expect(fight.boss.state).toBe('fight'); expect(fight.boss.attempts).toBe(1);
    expect(bot.health.alive).toBe(true); expect(fight.returned).toEqual([bot.id]);
    expect(bot.position.z).toBeCloseTo(fightRows.respawn[2]); expect(fight.ground.inDromos(bot.position)).toBe(true);
    expect(fight.seal.at(-1)).toBe(false);
    const saved = snapshotSimHost(host);
    let again: ReturnType<typeof kingRoom> | undefined;
    const restored = restoreSimHost(LEVEL, { rapier }, saved, target => { again = roomHost(target); });
    expect(again?.boss.state).toBe('fight'); expect(again?.party.engaged).toBe(2); expect(snapshotSimHost(restored)).toEqual(saved); restored.dispose();
    inside(bot, CENTRE.x + 2, CENTRE.z); tick(host, 2);
    expect(fight.seal.at(-1)).toBe(true);
  } finally { host.dispose(); }
});

test('J107: the fight resets only once nobody is inside', () => {
  const { host, lead, bot } = bots(), fight = roomHost(host);
  try {
    until(host, () => fight.boss.state === 'fight');
    fall(host, bot); tick(host, 3);
    expect(bot.position.z).toBeCloseTo(fightRows.respawn[2]); expect(lead.position.z).toBeCloseTo(40, 0);
    expect(['armed', 'intro']).toContain(fight.boss.state); expect(fight.party.engaged).toBe(0);
  } finally { host.dispose(); }
});

test('J104: a hazard wearing the fight tag shares to the next nearest from five players, as his blows do', () => {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  inside(lead, CENTRE.x + 1, CENTRE.z);
  const others = [1, 2, 3, 4].map(i => host.addPlayer(`bot:${String(i)}`, { x: CENTRE.x + 1 + i, y: 0, z: CENTRE.z })), fight = roomHost(host);
  try {
    until(host, () => fight.boss.state === 'fight');
    const before = others.map(bot => bot.health.attributes.health);
    host.combat.hit({ source: 'env', sourceTags: [fightRows.damageTag, 'feel.blow', 'cover.checked'], target: lead.health, amount: 10, point: lead.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
    tick(host, 2);
    expect(others.map((bot, i) => (before[i] ?? 0) - bot.health.attributes.health).filter(hurt => hurt > 0)).toHaveLength(1);
  } finally { host.dispose(); }
});

test('J105: when the King falls in a room each player with meaningful damage has their own reward, once', () => {
  const { host, lead, bot } = bots(), fight = roomHost(host), third = host.addPlayer('bot:2', { x: 0, y: 0, z: 40 });
  try {
    inside(lead, CENTRE.x - 2, CENTRE.z);
    until(host, () => fight.boss.state === 'fight');
    const actor = fight.fight.body(); if (actor === null) throw new Error('No King');
    const strike = (who: PlayerSim, amount: number): void => {
      host.combat.hit({ source: who.health, sourceTags: ['actor.player'], target: actor.combatActor(), amount, point: actor.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
    };
    actor.hp = actor.maxHp * 0.05; fight.boss.phase = 2; fight.boss.checkpoint = 2;
    strike(bot, 3); strike(lead, 4); strike(bot, actor.maxHp);
    until(host, () => fight.boss.state === 'victory');
    expect(fight.bounty.owed).toEqual([bot.id]);
    expect(fight.bounty.take(third.id)).toBe(false);
    expect(fight.bounty.take(bot.id)).toBe(true); expect(fight.bounty.take(bot.id)).toBe(false); expect(fight.bounty.owed).toEqual([]);
  } finally { host.dispose(); }
});

test('alone in a served world the King\'s reward is the player\'s, once', () => {
  const host = createSimHost(LEVEL, { rapier }), fight = roomHost(host), lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  host.respawn.served = true;
  try {
    inside(lead, CENTRE.x - 2, CENTRE.z);
    until(host, () => fight.boss.state === 'fight');
    const actor = fight.fight.body(); if (actor === null) throw new Error('No King');
    actor.hp = actor.maxHp * 0.05; fight.boss.phase = 2; fight.boss.checkpoint = 2;
    host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: actor.combatActor(), amount: actor.maxHp, point: actor.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
    until(host, () => fight.boss.state === 'victory');
    expect(fight.bounty.owed).toEqual([lead.id]);
    expect(fight.bounty.take(lead.id)).toBe(true); expect(fight.bounty.owed).toEqual([]);
  } finally { host.dispose(); }
});

test('each player takes the portal down alone, by the row\'s own program', () => {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0], entrance = { x: 14, y: 0, z: 14, facing: 0 };
  if (lead === undefined) throw new Error('No lead');
  lead.position.set(-14, 0, -14);
  const bot = host.addPlayer('bot:1', { x: entrance.x, y: 0, z: entrance.z + 1.5 });
  const fight = roomHost(host, portalOf(host, entrance));
  try {
    until(host, () => fight.inside(bot.id), 240);
    expect(fight.inside(lead.id)).toBe(false); expect(lead.position.x).toBeCloseTo(-14, 0);
    expect(bot.position.x).toBeCloseTo(portalRows.spawn.x, 0); expect(bot.position.z).toBeCloseTo(portalRows.spawn.z, 0);
  } finally { host.dispose(); }
});

test('a portal holds its fade, walks a player in, and puts them back at the door facing out', () => {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0], entrance = { x: 14, y: 0, z: 14, facing: 0 };
  if (lead === undefined) throw new Error('No lead');
  lead.position.set(entrance.x, 0, entrance.z + 1.5); lead.motor.resetAt(lead.position);
  const fight = roomHost(host, portalOf(host, entrance)), { hold } = portalRows.fade, dt = 1 / 60;
  const at = (): number[] => [lead.position.x, lead.position.z];
  const stand = (): void => { lead.position.set(entrance.x, 0, entrance.z + 1.5); lead.motor.resetAt(lead.position); };
  try {
    let frames = 0, stood = at();
    for (; frames < 240 && !fight.inside(lead.id); frames++) { stood = at(); stand(); tick(host); }
    expect(fight.inside(lead.id)).toBe(true);
    expect(frames * dt, 'a door decides at 10 Hz and holds its fade first').toBeGreaterThanOrEqual(hold);
    expect(stood[0], 'nobody moves through a fade').toBeCloseTo(entrance.x, 3);
    expect(lead.position.x).toBeCloseTo(portalRows.spawn.x, 3); expect(lead.position.z).toBeCloseTo(portalRows.spawn.z, 3); expect(lead.yaw).toBe(portalRows.spawn.yaw);
    const past = portalRows.end + 0.4;
    for (let i = 0; i < 240 && fight.inside(lead.id); i++) { lead.position.set(0, 0, past); lead.motor.resetAt(lead.position); tick(host); }
    expect(fight.inside(lead.id), 'past the corridor\'s end a player is out').toBe(false);
    expect(lead.moveScale).toBe(1);
    tick(host, 30);
    expect(lead.position.x).toBeCloseTo(entrance.x - Math.sin(entrance.facing) * portalRows.exitOffset, 0);
    expect(lead.position.z).toBeCloseTo(entrance.z - Math.cos(entrance.facing) * portalRows.exitOffset, 0);
  } finally { host.dispose(); }
});

test('a body under the room\'s floor comes back up while it stands inside, and nowhere else', () => {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0], entrance = { x: 14, y: 0, z: 14, facing: 0 };
  if (lead === undefined) throw new Error('No lead');
  lead.position.set(entrance.x, 0, entrance.z + 1.5); lead.motor.resetAt(lead.position);
  const fight = roomHost(host, portalOf(host, entrance));
  const sink = (depth: number): void => { lead.position.y = -depth; lead.motor.resetAt(lead.position); tick(host); };
  try {
    until(host, () => fight.inside(lead.id), 240);
    tick(host, 10);
    sink(1); expect(lead.position.y, 'a metre under: back on the floor').toBeGreaterThanOrEqual(-portalRows.floor.tolerance);
    sink(portalRows.floor.depth + 2); expect(lead.position.y, 'past the row\'s depth it is a fall, not a slip').toBeLessThan(-portalRows.floor.depth);
  } finally { host.dispose(); }
});

test('a paid record stays paid: a win lays no reward out, and the fight still ends', () => {
  const { host, lead, bot } = bots();
  host.removePlayer(bot.id); inside(lead, CENTRE.x + 2, CENTRE.z);
  const fight = roomHost(host, undefined, { defeated: true, rewardTaken: true, kills: 1 });
  try {
    until(host, () => fight.boss.state === 'fight');
    const body = fight.fight.body(); if (body === null) throw new Error('No King');
    body.hp = 1; fight.boss.phase = 2; fight.boss.checkpoint = 2;
    host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 9000, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    until(host, () => fight.boss.state === 'victory');
    expect(fight.rewards(), 'nothing to take').toBe(0);
    expect(fight.boss.rewardTaken).toBe(true); expect(fight.boss.takeReward()).toBe(false);
    expect(fight.boss.snapshot().saved).toMatchObject({ defeated: true, rewardTaken: true });
  } finally { host.dispose(); }
});

test('a death in a late phase keeps its checkpoint, and a reward not yet earned can\'t be taken', () => {
  const { host, lead, bot } = bots();
  host.removePlayer(bot.id); inside(lead, CENTRE.x + 2, CENTRE.z);
  const fight = roomHost(host);
  try {
    until(host, () => fight.boss.state === 'fight');
    expect(fight.boss.takeReward(), 'not beaten yet').toBe(false); expect(fight.boss.rewardTaken).toBe(false);
    fight.boss.phase = 1; fight.boss.checkpoint = 1;
    fall(host, lead); tick(host, 2);
    expect(fight.boss.state).not.toBe('fight');
    expect(fight.boss.checkpoint, 'the phase it reached stands').toBe(1);
    expect(lead.position.z).toBeCloseTo(fightRows.respawn[2]);
    expect(fight.rewards()).toBe(0);
  } finally { host.dispose(); }
});

test('one player fights the row exactly: no share, no scale, the door shuts and the death is the brain\'s', () => {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  inside(lead, CENTRE.x + 2, CENTRE.z);
  const fight = roomHost(host);
  try {
    until(host, () => fight.boss.state === 'fight');
    expect(fight.party.engaged).toBe(0); expect(fight.seal.at(-1)).toBe(true);
    fall(host, lead); tick(host, 2);
    expect(fight.boss.attempts).toBe(2); expect(lead.position.z).toBeCloseTo(fightRows.respawn[2]);
  } finally { host.dispose(); }
});

test('HA18 (0.113): the room\'s King module is compiled to the pinned brain\'s frame, as the format checks it', () => {
  const modules = new Map([[pinned.brain.program, kingModule.moduleRow]]), { shares, ...bare } = pinned.brain;
  expect(brainProgramErrors('king', pinned.brain, modules)).toEqual([]);
  if (shares === undefined) throw new Error('The King shares his program');
  const own = brainFields(bare);
  expect(brainProgramErrors('king', { ...pinned.brain, shares: { ...shares, fields: shares.fields.filter(name => !own.includes(name)).slice(1) } }, modules))
    .toEqual(['king brain program is compiled to its brain\'s frame']);
});
