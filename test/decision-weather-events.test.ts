import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import { SCRIPT_COMMANDS as DO, SCRIPT_EVENTS as ON, SCRIPT_READS as READ } from '@wildshard/format/scriptAbiIds';
import { decisionGuest, decisionWorld, runDecisionWorld, HARNESS_IDS, type DecisionWorld } from './fixtures/decisionHarness';

// HOST-AUDIT HA9 (format 0.99): a decision row hears the climate's `weather:state` [row, state, cell or 0] and
// `weather:strike` [row, strike, x, z] by the weather catalogue's handles, and `weatherShare` reads only a state.
const calm = { overcast: 0, rain: 0, wet: 0, wind: 0.5, fog: 0 };
const WEATHER = { sky: 'sky', storm: 'storm', clear: 'clear', bolt: 'bolt', squall: 'squall' };
function weathered(world: DecisionWorld): DecisionWorld {
  const rows = parseRows({ weather: [{ id: 'sky', initial: calm, soak: 0.1, dry: 0.1, modes: [{ id: 'live', hold: null, at: 0, dry: false }],
    states: [{ id: 'clear', next: 'storm', length: [30, 30], numbers: calm }, { id: 'storm', next: 'clear', length: [30, 30], numbers: { ...calm, rain: 1 } }],
    climate: { strikes: [{ id: 'bolt', states: ['storm'], every: [5, 5], radius: 0, reach: 5, hit: 'bump', push: { speed: 0, up: 0 }, sheltered: false }],
      cells: [{ id: 'squall', state: 'storm', at: [40, 0], shape: { kind: 'circle', radius: 10 }, edge: 2 }] } }],
  days: [], compendiums: [], loot: [], looks: [], species: world.source.rows.species, strikes: world.source.rows.strikes });
  world.source = { ...world.source, rows };
  return world;
}
const script = { on: ['weather:state', 'weather:strike'] as ('weather:state' | 'weather:strike')[], weather: WEATHER };
/** The weather handles the row's catalogue gives, read from a world running an empty guest. */
async function handles(): Promise<ReadonlyMap<string, number>> {
  const probe = await runDecisionWorld(weathered(decisionWorld(await decisionGuest(''), script)));
  try { return new Map(probe.decisions.registries.weather ?? []); } finally { probe.dispose(); }
}

test('HA9: a weather state turn and a strike reach a subscribed row by the catalogue\'s handles', async () => {
  const h = await handles(), at = (name: string): number => h.get(name) ?? -1;
  expect([...h.keys()].sort()).toEqual(['bolt', 'clear', 'sky', 'squall', 'storm']);
  const guest = await decisionGuest(`for(let i=0;i<events();i++){
if(ev(i,0)==${ON['weather:state']}&&ev(i,1)==${at('sky')}&&ev(i,2)==${at('storm')}&&ev(i,3)==${at('squall')})emit(${DO.field},${HARNESS_IDS.a},${HARNESS_IDS.phase},1,0);
if(ev(i,0)==${ON['weather:strike']}&&ev(i,1)==${at('sky')}&&ev(i,2)==${at('bolt')}&&ev(i,3)==40&&ev(i,4)==-3)emit(${DO.field},${HARNESS_IDS.a},${HARNESS_IDS.phase},2,0);}`);
  const run = await runDecisionWorld(weathered(decisionWorld(guest, script)));
  const phase = (): number | undefined => run.decisions.publication().fields.find(row => row.actor === HARNESS_IDS.a && row.field === HARNESS_IDS.phase)?.value;
  try {
    run.live.host.events.emit('weather:state', { row: 'sky', state: 'storm', cell: 'squall' });
    run.decide();
    expect(phase(), 'the squall turned to storm').toBe(1);
    run.live.host.events.emit('weather:strike', { row: 'sky', strike: 'bolt', at: [40, -3] });
    run.decide();
    expect(phase(), 'the bolt fell at (40, -3)').toBe(2);
  } finally { run.dispose(); }
});

test('HA9: weatherShare reads a state; a strike\'s handle is refused, not read as 0', async () => {
  const h = await handles();
  const reads = (name: string) => decisionGuest(`emit(${DO.field},${HARNESS_IDS.a},${HARNESS_IDS.phase},1+read(${READ.weatherShare},${h.get(name) ?? -1},0),0);`);
  const share = { ...script, reads: ['weatherShare'] as 'weatherShare'[], on: ['tick'] as 'tick'[], tick: 10 as const };
  const state = await runDecisionWorld(weathered(decisionWorld(await reads('storm'), share)));
  try {
    state.decide();
    expect(state.decisions.host.metrics()[0]).toMatchObject({ refusals: 0, disabled: false });
    expect(state.decisions.publication().fields).toContainEqual({ actor: HARNESS_IDS.a, field: HARNESS_IDS.phase, value: 1 });
  } finally { state.dispose(); }
  const strike = await runDecisionWorld(weathered(decisionWorld(await reads('bolt'), share)));
  try {
    strike.decide();
    expect(strike.decisions.publication().fields).not.toContainEqual({ actor: HARNESS_IDS.a, field: HARNESS_IDS.phase, value: 1 });
  } finally { strike.dispose(); }
});

test('HA19: a row bound to a happening the quest table does not declare is refused by name', async () => {
  await expect(runDecisionWorld(decisionWorld(await decisionGuest(''), { binding: { happening: 'market.day' } }))).rejects.toThrow(/happening/u);
});
