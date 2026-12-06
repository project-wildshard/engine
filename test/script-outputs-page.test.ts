// WASM-HOST H22: what a server decision says reaches a page seated on its cell. Strikes, flags and actor channels rode
// the wire already; a decision's `cue` and global `channel` went only into `publication()`, which only the bake read,
// so from a cell they never reached a page. They now go out as view calls (`decision.cue:<id>`, `decision.channel:<id>`).
import { expect, test } from 'vitest';
import { SCRIPT_V1_COMMANDS as DO } from '@wildshard/format/scriptAbiV1';
import { parseClientChannels } from '@wildshard/format/clientChannels';
import type { NetView } from '../src/shared/engine/net/messages';
import { NetClient } from '../src/client/engine/net/client';
import { NetRoom } from '../src/server/engine/net/room';
import { SimNetWorld } from '../src/server/engine/net/simWorld';
import { ANIMAL_CLASS } from '../src/shared/engine/net/netSchemas';
import { decisionChannelWord, decisionCueWord } from '../src/shared/game/shardfile/wirePrompts';
import { directLoopback } from '../src/test/engine/netLoopback';
import { decisionGuest, decisionWorld, runDecisionWorld, HARNESS_IDS, type DecisionRun } from './fixtures/decisionHarness';
import { sdkBuiltJson } from './fixtures/sdk-built/snapshots';

// Once: actor.a strikes actor.b, raises the world flag `done`, says cue `thud` where it stands and sets channel
// `cosmetic` to 0.75.
const SAYS = `if(state(0)==0){emit(${DO.strike},${HARNESS_IDS.a},1,${HARNESS_IDS.b},0);emit(${DO.flag},0,1,1,0);`
  + `emit(${DO.cue},${HARNESS_IDS.a},1,0,0);emit(${DO.channel},0,1,0.75,0);setState(0,1);}`;

interface Seated { readonly run: DecisionRun; readonly room: NetRoom; readonly views: NetView[][]; readonly clients: NetClient[]; tick: (n?: number) => void; join: () => number; dispose: () => void }
async function seated(): Promise<Seated> {
  const world = decisionWorld(await decisionGuest(SAYS), { on: ['start', 'tick'], tick: 10, commands: ['strike', 'flag', 'cue', 'channel'],
    cues: { thud: 'thud' }, channels: { cosmetic: 'cosmetic' } });
  world.source.audio.cues = [{ id: 'thud', voice: 'thud' }];
  world.source.clientChannels = parseClientChannels(sdkBuiltJson('cosmetic-zero-channel.json'));
  const run = await runDecisionWorld(world), { host } = run.live, room = new NetRoom({ world: new SimNetWorld(host), step: () => { host.step(); } });
  const links: ReturnType<typeof directLoopback>[] = [], clients: NetClient[] = [], views: NetView[][] = [];
  const pump = (): void => { for (const link of links) link.pump(); };
  const join = (): number => {
    const link = directLoopback(), client = new NetClient(link.client), heard: NetView[] = [];
    client.onView(view => { heard.push(view); });
    links.push(link); clients.push(client); views.push(heard);
    room.join(link.server); client.hello(); link.pump();
    return clients.length - 1;
  };
  join(); join(); room.open(); pump();
  return { run, room, views, clients, join, tick: (n = 1) => { for (let i = 0; i < n; i++) { room.tick(); pump(); } }, dispose: () => { room.dispose(); run.dispose(); } };
}

test('a strike: each page sees the struck body lose its hp', async () => {
  const cell = await seated();
  try {
    cell.tick(14);
    expect(cell.run.live.host.entities.get('actor.b')?.hp).toBe(93);
    for (const client of cell.clients) {
      const [handle] = [...client.entities].find(([, info]) => info.cls.cls === ANIMAL_CLASS.cls && info.id === 'actor.b') ?? [];
      if (handle === undefined) throw new Error('The page has no actor.b');
      expect(client.interpolator.fields(handle, Number.MAX_SAFE_INTEGER)?.['hp']).toBe(93);
    }
  } finally { cell.dispose(); }
});

test('a world flag: each page has it up', async () => {
  const cell = await seated();
  try {
    cell.tick(14);
    expect(cell.run.live.host.flags.has('done')).toBe(true);
    for (const client of cell.clients) expect(client.flags().has('done')).toBe(true);
  } finally { cell.dispose(); }
});

test('a cue: each page hears it once, where its actor stood', async () => {
  const cell = await seated();
  try {
    cell.tick(14);
    const body = cell.run.live.host.entities.get('actor.a'); if (body === undefined) throw new Error('Missing actor.a');
    for (const heard of cell.views) {
      const said = heard.filter(view => view.name === decisionCueWord('thud'));
      expect(said).toHaveLength(1);
      expect(said[0]?.args[0]).toBeCloseTo(body.position.x, 1); expect(said[0]?.args[2]).toBeCloseTo(body.position.z, 1);
    }
  } finally { cell.dispose(); }
});

test('a channel: each page hears its value, and a page that joins later hears the last one', async () => {
  const cell = await seated();
  try {
    cell.tick(14);
    for (const heard of cell.views) expect(heard.filter(view => view.name === decisionChannelWord('cosmetic')).map(view => view.args)).toEqual([[0.75]]);
    const late = cell.join(); cell.tick(3);
    expect(cell.views[late]?.filter(view => view.name === decisionChannelWord('cosmetic')).map(view => view.args)).toEqual([[0.75]]);
    // a cue is no standing look: the late page never hears the one said before it came
    expect(cell.views[late]?.some(view => view.name === decisionCueWord('thud'))).toBe(false);
  } finally { cell.dispose(); }
});
