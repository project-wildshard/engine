import { expect, test } from 'vitest';
import { SCRIPT_COMMANDS as DO, SCRIPT_READS as READ } from '@wildshard/format/scriptAbiIds';
import { buildDecisionRegistries } from '@wildshard/format/decisionBindings';
import { campBodyRows } from '@wildshard/format/campParts';
import { campGoal } from '../src/server/game/shardfile/campGoals';
import { campedShard } from '../src/shared/game/shardfile/creatureCamps';
import { decisionGuest, decisionWorld, runDecisionWorld, type DecisionWorld } from './fixtures/decisionHarness';

// HOST-AUDIT HA15: a shard's own decision row says where its camps go (`camp.goal`), and reads a weather channel. A camp
// is named among the row's spawns (its bodies' spawn group), handled after every actor and group.
const every = { on: ['start', 'tick'] as ('start' | 'tick')[], tick: 10 as const };
/** The harness with a two-body camp, `herd`, of its boar, named `herd` in the row's spawns. */
function camped(world: DecisionWorld, commands: DecisionWorld['script']['commands']): DecisionWorld {
  world.source.creatures.camps = [{ id: 'herd', species: 'boar', count: { min: 2, max: 2 }, area: { kind: 'disc', at: [20, 20], radius: 3 }, brain: null, strike: null,
    points: [{ at: [20, 0, 20] }, { at: [22, 0, 20] }] } as never];
  world.script = { ...world.script, commands: [...world.script.commands, ...commands], reads: ['weatherChannel'], spawns: { herd: 'herd' } } as never;
  return world;
}
// the sdk and the sim number handles from the shard's own rows plus the bodies its camps with points stand (herd.1, herd.2):
// actors a, b and those bodies hold 1 to 4, the camp comes after them. Codex round 1: the sdk's handle is checked below,
// so the two cannot drift apart again
const HERD = 5;

test('a row gives a camp a wander goal, saved, and lets it go with r 0', async () => {
  const guest = await decisionGuest(`if(state(0)==0){emit(${DO['camp.goal']},${HERD},30,40,3.5);}else{emit(${DO['camp.goal']},${HERD},0,0,0);}setState(0,read(${READ.weatherChannel},1,0)+1);`);
  const world = camped(decisionWorld(guest, { ...every }), ['camp.goal']), run = await runDecisionWorld(world);
  try {
    const shard = campedShard(world.source);
    const named = campBodyRows(world.source.creatures.camps ?? []).map(row => row.id);
    expect(buildDecisionRegistries(world.source, [], undefined, [], [world.script] as never, named).spawns?.get('herd'), 'the sdk\'s handle').toBe(HERD);
    run.decide();
    expect(run.decisions.host.metrics()[0]).toMatchObject({ refusals: 0 });
    expect(campGoal(run.live.host, shard, 'herd.1')).toEqual({ x: 30, z: 40, r: 3.5 });
    expect(campGoal(run.live.host, shard, 'actor.a'), 'a body of no camp').toBeNull();
    const saved = run.live.host.adapters.get('creatures.camp-goals')?.snapshot();
    expect(saved).toEqual([['herd', 30, 40, 3.5]]);
    run.decide();
    expect(campGoal(run.live.host, shard, 'herd.2'), 'r 0 lets go').toBeNull();
    run.live.host.adapters.get('creatures.camp-goals')?.restore(saved as never);
    expect(campGoal(run.live.host, shard, 'herd.2'), 'restored').toEqual({ x: 30, z: 40, r: 3.5 });
  } finally { run.dispose(); }
});

test('a camp with no group has no centre to stand: the row refuses', async () => {
  const guest = await decisionGuest(`emit(${DO['camp.centre']},${HERD},1,2,0);`);
  const run = await runDecisionWorld(camped(decisionWorld(guest, { ...every }), ['camp.centre']));
  try { run.decide(); expect(run.decisions.host.metrics()[0]?.refusals).toBeGreaterThan(0); } finally { run.dispose(); }
});
