import { Vector3 } from 'three';
import type { ElitePlay } from './scriptEliteWorld';

/**
 * HOST-AUDIT HA18 (lanes pine-elites to pine-elites-3): the plays each Pine elite's brain is held to against Pine's own
 * fight (its guest; Pine r39, `elites` on, its `pine.elites` brain), shared by the TS references' world tests and the AS fold's.
 */
export const PINE_ELITE_PLAYS = {
  /** the lead 3 m off: burst, roar, charge, swipe */
  blackpaw: { id: 'blackpaw', offset: 3, ticks: 900, saves: [300, 600], stood: 200, blows: 5, modes: [3, 4, 6] },
  /** circle, charge, charge again */
  ironhide: { id: 'ironhide', offset: 6, ticks: 900, saves: [300, 600], stood: 200, blows: 2, modes: [2, 3] },
  /** the lead far off: his wander draws */
  ironhideWander: { id: 'ironhide', offset: 120, ticks: 900, saves: [450], stood: 150, blows: 0 },
  /** chased: flee, fade, come back (draws and ground), fade again */
  ghost: { id: 'ghost-stag', offset: 8, ticks: 900, saves: [300, 600], stood: 200, blows: 0, modes: [2, 3, 4], chase: 30 },
  /** w3-ports' rivals play: at dusk, the lead 3 m off and a blow on him every second; he bugles, calls his rivals, who rise
   *  around the lead and fight */
  bull: { id: 'imperial-bull', offset: 3, ticks: 900, saves: [300, 600], stood: 200, blows: 2, modes: [2, 3, 4], rivalModes: [3],
    setup: (live, id) => {
      const { host } = live, bull = host.entities.get(id), lead = [...host.players.values()][0];
      if (bull === undefined || lead === undefined || host.dayClock === undefined) throw new Error('No Imperial Bull');
      host.dayClock.phase = 0.95;
      host.onStep('proof.hit', () => {
        if (bull.alive && host.state.tick % 60 === 0) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: bull.combatActor(),
          amount: bull.maxHp * 0.03, point: bull.position.clone(), dir: new Vector3(0, 0, 1) });
      });
    } },
} as const satisfies Readonly<Record<string, ElitePlay>>;
