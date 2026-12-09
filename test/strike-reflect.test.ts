// oxlint-disable-next-line import/no-nodejs-modules -- The room consumes the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { parseRows } from '@wildshard/format/rows';
import { authoredStrikeFixture } from './fixtures/authored-strike';

// HOST-AUDIT HA14 (HD38): a `reflects` blow turns a `reflectable` creature flight back at its causer; it then flies for
// the player who turned it and meets the creature, not a player. A flight that is not reflectable flies on.
const rapier = loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const actorId = 'fixture.actor', playerId = 'actor.player', strikeId = 'fixture.fireball';

async function turned(reflectable: boolean): Promise<{ turned: number; player: number; creature: number; saved: unknown }> {
  const fixture = authoredStrikeFixture(strikeId, 20, { damage: 11, projectile: { speed: 20, gravity: 0, radius: 0.1 } });
  if (reflectable) fixture.rows = parseRows({ ...fixture.rows, strikes: fixture.rows.strikes.map(row => ({ ...row, reflectable: true })) });
  const world = createShardfileSim(fixture, new Map(), { rapier: await rapier });
  try {
    const { host } = world, player = host.players.get(playerId), body = host.entities.get(actorId);
    if (player === undefined || body === undefined) throw new Error('Missing fixture');
    const dealt = new Map<string, number>();
    host.events.on('damage.dealt', ({ req, dealt: amount }) => { dealt.set(req.target.id, (dealt.get(req.target.id) ?? 0) + amount); }, host.scope);
    for (let n = 0; n < 40; n++) host.step(); // the fireball is well on its way
    const origin = player.position.clone().setY(player.position.y + 1), facing = new Vector3().subVectors(body.position, player.position).setY(0).normalize();
    const count = host.reflectFlights(origin, facing, 40, 6, playerId);
    const saved = host.adapters.get('creatures.strike-flight')?.snapshot();
    for (let n = 0; n < 120; n++) host.step();
    return { turned: count, player: dealt.get(playerId) ?? 0, creature: dealt.get(actorId) ?? 0, saved };
  } finally { world.dispose(); }
}

test('a reflects blow turns a reflectable flight back on its causer, and leaves one that is not', async () => {
  const back = await turned(true);
  expect(back.turned).toBe(1);
  expect((back.saved as ({ by?: string } | null)[]).filter(row => row !== null).map(row => row.by)).toEqual([playerId]);
  expect(back.player).toBe(0); expect(back.creature).toBe(11);
  const on = await turned(false);
  expect([on.turned, on.player, on.creature]).toEqual([0, 11, 0]);
});
