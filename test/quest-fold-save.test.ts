// HOST-AUDIT HA19 (`questWasm`, lane zone-fix): a zone that folds its quest chain into a module it already ships (the
// quest table's step rules row carries the `decision`) and serves its quest from the table's `servers` row keeps every
// live save. Pine's fold adds the chain's signal and observation names to its life module's shares (the King's encounter
// brain names that module) and the `servers` row to its quests; neither is decision state. So a save made before the
// fold restores after it and plays on as it would have before; every other change still refuses.
// oxlint-disable-next-line import/no-nodejs-modules -- The actual host consumes the shipped native physics bytes.
import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { parseDecisionScripts } from '@wildshard/format/decisionScripts';
import { emptyShardfile } from '../src/shared/host/author';
import { decisionGuest } from './fixtures/decisionHarness';
import { hashImmutableBytes } from '../src/shared/host/immutable';
import { createShardfileSim, bindShardfileSim, type ShardfileSimulation } from '../src/server/game/shard/simulation';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { restoreSimHost } from '../src/server/engine/sim/restore';
import { sameSavedContract, savedQuestFoldContract } from '../src/shared/engine/sim/encounterSaveContract';

const rapier = loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
let bytes: Uint8Array = new Uint8Array();
// a guest that counts its calls and raises its flag on its third (after the save)
beforeAll(async () => { bytes = await decisionGuest('setState(0,state(0)+1);if(state(0)==3){emit(7,0,1,1,0);}'); });

/** Pine's fold, its own rows (written by Pine's quest-wasm tests): the step rules row with its decision, and the servers row. */
const fixture = (name: string): Record<string, unknown> => JSON.parse(readFileSync(`test/fixtures/quest-wasm/${name}.json`, 'utf8')) as Record<string, unknown>;
const STEPS = fixture('zone-steps'), SERVERS = fixture('zone-server')['servers'] as unknown[];

function world(folded: boolean) {
  const source = emptyShardfile({ slug: 'quest-fold', name: 'Quest Fold', author: 'Test', seed: 2, revision: 1 });
  source.state.shared = [{ id: 89, name: 'phase', type: 'i32', privacy: 'public', default: 0, min: 0, max: 3 }];
  source.quests.flags = ['done'];
  if (folded) Object.assign(source.quests, { stepRules: [{ id: 'steps', rules: STEPS['rules'], decision: STEPS['decision'] }], servers: SERVERS } as Partial<Shardfile['quests']>);
  const hash = hashImmutableBytes(bytes), scripts = parseDecisionScripts([{ id: 'life', abi: '2.0', side: 'sim', module: `blobs/wasm/${hash}.wasm`, source: 'behaviour/life.as',
    binding: { shard: true }, onFail: 'hold', on: ['start', 'tick'], tick: 5, reads: [], commands: ['flag'], stateVersion: 1,
    state: [{ name: 'calls', type: 'i32', default: 0, scope: 'binding' }], params: {}, flags: { done: 'done' } }]);
  const sections = new Map<string, unknown>([['sim/scripts', scripts]]);
  return { source, assets: new Map([[hash, bytes]]), options: { sections } };
}
/** A saved host without the decision contract it carries (each side writes its own). */
const played = (value: unknown): unknown => {
  if (typeof value === 'string' && value.startsWith('{"contract":')) { const { contract: _contract, ...rest } = JSON.parse(value) as Record<string, unknown>; return rest; }
  if (Array.isArray(value)) return value.map(played);
  if (value !== null && typeof value === 'object' && !ArrayBuffer.isView(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, played(entry)]));
  return value;
};

test('a save from before the fold restores after it and plays on as an unfolded restore does', async () => {
  const R = await rapier, off = world(false), first = createShardfileSim(off.source, off.assets, { ...off.options, rapier: R });
  const resumed: ShardfileSimulation[] = [];
  try {
    for (let i = 0; i < 9; i++) first.host.step();
    const saved = snapshotSimHost(first.host);
    const restore = (side: ReturnType<typeof world>) => restoreSimHost(first.host.level, { rapier: R }, saved, host => {
      resumed.push(bindShardfileSim(host, side.source, side.assets, { ...side.options, rapier: R, restoring: true }));
    });
    const unfolded = restore(world(false)), folded = restore(world(true));
    expect(played(snapshotSimHost(folded))).toEqual(played(snapshotSimHost(unfolded)));
    for (let i = 0; i < 30; i++) { unfolded.step(); folded.step(); }
    expect(played(snapshotSimHost(folded))).toEqual(played(snapshotSimHost(unfolded)));
    expect(played(snapshotSimHost(folded))).not.toEqual(played(saved));
  } finally { for (const sim of resumed) sim.dispose(); first.dispose(); }
});

test('the fold\'s names leave the brain\'s shares; any other change still refuses', () => {
  const names = new Set(['quest.talkMiller', 'quest.followStag', 'quest.paid', 'quest.thanked']), pick = savedQuestFoldContract(names);
  const brain = (fields: string[], signals: string[]) => ({ program: 'pine.life.projection', shares: { fields, signals } });
  const contract = (shares: object, servers?: unknown[]): string => JSON.stringify({ rows: [], encounters: [{ id: 'king', entity: 'king', brain: shares }],
    quests: { flags: ['done'], ...(servers === undefined ? {} : { servers }) } });
  const before = contract(brain(['here', 'radius', 'x'], ['secret', 'shelterGoal']));
  const after = contract(brain(['here', 'quest.paid', 'quest.thanked', 'radius', 'x'], ['quest.followStag', 'quest.talkMiller', 'secret', 'shelterGoal']), SERVERS);
  expect(sameSavedContract(before, after, pick)).toBe(true);
  expect(sameSavedContract(after, after, pick)).toBe(true);
  // a name the step decision does not declare, a changed name, a changed program: refused
  expect(sameSavedContract(before, contract(brain(['here', 'quest.paid', 'radius', 'x', 'y'], ['secret', 'shelterGoal'])), pick)).toBe(false);
  expect(sameSavedContract(before, contract(brain(['here', 'radius', 'z'], ['secret', 'shelterGoal'])), pick)).toBe(false);
  expect(sameSavedContract(before, contract({ ...brain(['here', 'radius', 'x'], ['secret', 'shelterGoal']), program: 'other' }), pick)).toBe(false);
  // with no step decision, the shares are read exactly
  expect(sameSavedContract(before, after, savedQuestFoldContract(new Set()))).toBe(false);
});
