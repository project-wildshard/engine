import { expect, test } from 'vitest';
import { ChainLegStuck, planChainLegs, type ChainSources } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane quest-chain): the chain driver plans a zone's legs from its product's rows. A Pine-shaped table:
// a talk starts it, two levers open a gate, a pickup behind the gate feeds a lantern, a cable, a guide by night, a fight
// and a dawn nothing raises.
const PINE: ChainSources = {
  quest: { id: 'wardens', startWhen: { all: ['talked:ranger'] }, steps: [
    { id: 'pond', done: { all: ['lit:pond'] } }, { id: 'zip', done: { all: ['used:zip'] } }, { id: 'stag', done: { all: ['followed:stag'] } },
    { id: 'king', done: { all: ['dead:king'] } }, { id: 'dawn', done: { all: ['seen:dawn'] } }] },
  rows: [
    { id: 'lantern.pond', sets: ['lit:pond'], needs: [{ none: ['lit:pond'] }, { all: ['taken:glass'] }] },
    { id: 'glass', sets: ['taken:glass'], needs: [{ all: ['open:sluice'] }] },
    { id: 'log-a', sets: ['lever:log-a'], needs: [{ all: ['talked:ranger'] }] },
    { id: 'log-b', sets: ['lever:log-b'], needs: [{ all: ['talked:ranger'] }] },
  ],
  speakers: [{ kind: 'ranger', sets: ['talked:ranger', 'wait:night'] }],
  guides: [{ id: 'stag', sets: ['followed:stag'] }],
  gates: [{ flag: 'open:sluice', needs: ['lever:log-a', 'lever:log-b'] }],
  cables: ['ph.zipline'],
};

test('the legs run in the chain\'s order, each after what its provider needs, once', () => {
  expect(planChainLegs(PINE).map(leg => `${leg.step} ${leg.kind} ${leg.target}`)).toEqual([
    'start talk ranger', 'pond interact log-a', 'pond interact log-b', 'pond gate open:sluice', 'pond interact glass',
    'pond interact lantern.pond', 'zip cable ph.zipline', 'stag follow stag', 'king fight king', 'dawn clock seen:dawn']);
});

test('a flag a provider needs that needs itself refuses by name', () => {
  const loop: ChainSources = { ...PINE, rows: [{ id: 'a', sets: ['x'], needs: [{ all: ['y'] }] }, { id: 'b', sets: ['y'], needs: [{ all: ['x'] }] }],
    quest: { id: 'q', steps: [{ id: 's', done: { all: ['x'] } }] } };
  expect(() => planChainLegs(loop)).toThrow('Quest chain flag x needs itself');
});

test('a `used:` flag with two cables is not guessed; it waits on the clock and says so where it sticks', () => {
  const [leg] = planChainLegs({ ...PINE, cables: ['a', 'b'], quest: { id: 'q', steps: [{ id: 'zip', done: { all: ['used:zip'] } }] } });
  expect(leg).toEqual({ step: 'zip', flag: 'used:zip', kind: 'clock', target: 'used:zip' });
  if (leg === undefined) throw new Error('No leg');
  expect(new ChainLegStuck(leg, 42, 'flag not raised').message).toBe('Quest chain stuck at zip/clock used:zip (used:zip) on tick 42: flag not raised');
});

// HOST-AUDIT HA19 (lane dw-quests-2): an isle-shaped table: a chest's contents feed a beacon, a guard's death frees the
// held sword, two plates hold a door open, a captain falls and the reward is seen where the spot table looks from.
const ISLE: ChainSources = {
  quest: { id: 'ring', startWhen: { all: ['talked:castaway'] }, steps: [
    { id: 'shards', done: { all: ['shard:lookout', 'shard:cave'] } }, { id: 'captain', done: { all: ['dead:captain'] } },
    { id: 'reward', done: { all: ['seen:reward'] } }] },
  rows: [
    { id: 'castaway.talk', sets: ['talked:castaway'] },
    { id: 'chest', sets: ['open:chest', 'has:flint'], needs: [{ all: ['talked:castaway'] }] },
    { id: 'beacon', sets: ['lit:beacon'], needs: [{ all: ['has:flint'] }] },
    { id: 'shard-lookout', sets: ['shard:lookout'], needs: [{ all: ['lit:beacon', 'dead:sailor'] }] },
    { id: 'shard-cave', sets: ['shard:cave'], needs: [{ all: ['open:sluice'] }] },
  ],
  speakers: [], guides: [], cables: [],
  gates: [{ flag: 'open:sluice', needs: ['plate:a', 'plate:b'] }],
  acquisition: { id: 'iron-sword', kind: 'sailor' },
  finale: { flag: 'seen:reward', x: 0, y: 0, z: 0 },
};

test('dw-quests-2: plates, a freed acquisition and the finale are legs of their own', () => {
  expect(planChainLegs(ISLE).map(leg => `${leg.step} ${leg.kind} ${leg.target}`)).toEqual([
    'start interact castaway.talk', 'shards interact chest', 'shards interact beacon', 'shards fight sailor', 'shards acquire iron-sword',
    'shards interact shard-lookout', 'shards plates open:sluice', 'shards interact shard-cave', 'captain fight captain', 'reward finale reward']);
});

// HOST-AUDIT HA19 (lane nal-quests): a chapter view's story: its speakers' lines, its taming bond and its carried round
const PLAINS: ChainSources = {
  quest: { id: 'tulpar', startWhen: { all: ['talked:elder'] }, steps: [{ id: 'tame', done: { all: ['tamed:horse'] } },
    { id: 'kokpar', done: { all: ['won:kokpar'] } }, { id: 'home', done: { all: ['told:tulpar'] } }] },
  rows: [], guides: [], gates: [], cables: [], bonds: ['tamed:horse'], carried: { quest: 'tulpar', flags: ['won:kokpar'] },
  speakers: [{ kind: 'elder', sets: ['talked:elder', 'told:tulpar'], at: { x: 1, z: 2 } }],
};
test('nal-quests: a bond flag is a tame leg and a carried round\'s flag a carry leg', () => {
  expect(planChainLegs(PLAINS).map(leg => `${leg.step} ${leg.kind} ${leg.target}`)).toEqual([
    'start talk elder', 'tame tame tamed:horse', 'kokpar carry tulpar', 'home talk elder']);
  expect(planChainLegs({ ...PLAINS, bonds: undefined, carried: undefined }).map(leg => leg.kind)).toEqual(['talk', 'clock', 'clock', 'talk']);
});
