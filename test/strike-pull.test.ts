// oxlint-disable-next-line import/no-nodejs-modules -- The host consumes the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createSimHost, type SimCommand, type SimHost } from '../src/server/engine/sim';
import { installStrikePulls, STRIKE_PULLS } from '../src/server/game/shardfile/strikePull';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA14 (HD38): a blow's `pull` draws the struck creature toward its striker until `stop` metres apart; a
// creature heavier than the pull's `mass` stays, and the pull rides the save.
const rapier = loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 };
const tick = (host: SimHost, count: number): void => { for (let i = 0; i < count; i++) host.step(new Map([...host.players.keys()].map(id => [id, still]))); };
const gap = (host: SimHost, id: string): number => {
  const body = host.entities.get(id), lead = leadPlayer(host);
  if (body === undefined) throw new Error('Missing creature');
  return Math.hypot(body.position.x - lead.position.x, body.position.z - lead.position.z);
};

test('a pull draws the struck creature to `stop` metres from its striker, and a heavier one stays', async () => {
  const host = createSimHost(SIM_LEVEL, { rapier: await rapier });
  try {
    const [id] = [...host.entities.keys()], lead = leadPlayer(host);
    if (id === undefined) throw new Error('Missing creature');
    const pulls = installStrikePulls(host, () => 120);
    const body = host.entities.get(id); if (body === undefined) throw new Error('Missing creature');
    body.position.set(lead.position.x + 9, body.position.y, lead.position.z); // stand it well off
    const before = gap(host, id);
    expect(before).toBeGreaterThan(4);
    pulls.start(id, lead.id, { moves: 'target', speed: 8, stop: 2, seconds: 3, mass: 100 }); // 120 kg is over 100: it stays
    expect(host.adapters.get(STRIKE_PULLS)?.snapshot()).toEqual([]);
    pulls.start(id, lead.id, { moves: 'target', speed: 8, stop: 2, seconds: 3 });
    tick(host, 3);
    expect(gap(host, id)).toBeLessThan(before);
    const saved = host.adapters.get(STRIKE_PULLS)?.snapshot();
    expect(saved).toEqual([[id, lead.id, 8, 2, expect.any(Number), expect.any(Number)]]);
    tick(host, 240);
    expect(Math.abs(gap(host, id) - 2)).toBeLessThan(1.2);
    expect(host.adapters.get(STRIKE_PULLS)?.snapshot()).toEqual([]);
    host.adapters.get(STRIKE_PULLS)?.restore(saved ?? []);
    expect(host.adapters.get(STRIKE_PULLS)?.snapshot()).toEqual(saved);
  } finally { host.dispose(); }
});
