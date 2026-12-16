import { test } from 'vitest';
import { Vector3 } from 'three';
import { loadScaledMs } from './fixtures/loadBudget';
import { BULL_ROWS, bullLaw } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites-2): the Imperial Bull's law as an in-step encounter brain (the TS reference), lent to
// all three of his bodies, plays his guest tick for tick in a room of the pinned Pine Hollow, as w3-ports' rivals play
// does: at dusk, the lead 3 m off and a blow on him every second, he bugles, calls his two rivals, who rise around the
// lead and fight; a save of the guest's room mid-fight and one of the brain's both stand under the brain.
const law = { rows: BULL_ROWS, program: (params: Readonly<Record<string, number>>) => bullLaw({ lairX: params['lairX'] ?? 0, lairZ: params['lairZ'] ?? 0,
  lairRadius: params['lairRadius'] ?? 0, awareRadius: params['awareRadius'] ?? 0, main: params['main'] ?? 0, rival0: params['rival0'] ?? 0, bound: params['bound'] ?? 0 }) };

test('Imperial Bull: the brain plays his guest and his rivals, and both saves stand under it', async () => {
  await playBoth({ id: 'imperial-bull', offset: 3, ticks: 900, saves: [300, 600], stood: 200, blows: 2, modes: [2, 3, 4], rivalModes: [3],
    setup: (live, id) => {
      const { host } = live, bull = host.entities.get(id), lead = [...host.players.values()][0];
      if (bull === undefined || lead === undefined || host.dayClock === undefined) throw new Error('No Imperial Bull');
      host.dayClock.phase = 0.95;
      host.onStep('proof.hit', () => {
        if (bull.alive && host.state.tick % 60 === 0) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: bull.combatActor(),
          amount: bull.maxHp * 0.03, point: bull.position.clone(), dir: new Vector3(0, 0, 1) });
      });
    } }, law);
}, loadScaledMs(120_000));
