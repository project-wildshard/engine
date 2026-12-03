// meta QA 12-01 row 7 (found fixing row 4): Pine Hollow's server talk steps never ran. A page reads its talks itself; it
// pressed the miller's prompt once, as `miller.talk`, where a quest host names the route `talk.miller`, and sent no press per
// line, so the server's reading never finished and the miller's payment (errand:paid, three ribbons, four resin) never
// landed on the server. A page now says `miller.talked` when its talk finishes, and the server runs the talk's steps.
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { questBooks } from '../src/shared/engine/quest/players';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { STORY_ACT, TALKED_ACT } from '../src/shared/engine/net/acts';
import { nativeInventories } from '../src/shared/game/inventoryLaw';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';

async function pine() {
  const directory = builtFolder('pine-hollow'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const live = await createNativeHeadlessResident({ product, shard: product.shardfile, assets, rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) }, undefined, { room: true });
  return { live, directory };
}
/** Where the pin stands a speaker: its own npc row, read by slug. */
function speaker(directory: string, id: string): { x: number; z: number } {
  const rows = JSON.parse(readFileSync(`${directory}/sections/actors/npcs.json`, 'utf8')) as { questNpcs?: { at: { x: number; z: number }; install?: { id?: string } }[] };
  const row = rows.questNpcs?.find(entry => entry.install?.id === id);
  if (row === undefined) throw new Error(`Missing speaker ${id}`);
  return row.at;
}

test('a page\'s finished talk with the miller runs his payment on the server, once', { timeout: 120_000 }, async () => {
  const { live, directory } = await pine();
  try {
    const { host } = live, lead = leadPlayer(host), book = questBooks(host).of(lead.id);
    let seq = 0;
    /** One tick's acts from the page, in the order it sent them. */
    const send = (...ids: string[]): void => { live.step([], undefined, new Map([[lead.id, ids.map(id => ({ kind: 'interact', seq: ++seq, id }))]]) as never); };
    const stand = (at: { x: number; z: number }): void => { lead.position.set(at.x, host.groundHeightAt(at.x, at.z) + 0.1, at.z); lead.motor.resetAt(lead.position); };
    const held = (item: string): number => Object.values(nativeInventories(host)).reduce((sum, pack) => sum + (pack[item] ?? 0), 0);
    const miller = speaker(directory, 'npc-miller'), ribbons = held('lodge-ribbon'), resin = held('amber-resin');
    book.flags.set('errand:done'); // the race is cleared: the miller's next talk thanks and pays
    stand({ x: miller.x + 60, z: miller.z + 60 });
    send(`${STORY_ACT}errand:thanked`, `miller${TALKED_ACT}`);
    expect(book.flags.has('errand:paid'), 'not from across the map').toBe(false);
    stand(miller);
    send('miller.talk'); // the prompt's press opens the page's talk; nothing is paid yet
    expect(book.flags.has('errand:paid')).toBe(false);
    send(`${STORY_ACT}errand:thanked`, `miller${TALKED_ACT}`); // the talk finishes: its flag, then its end
    expect(book.flags.has('errand:thanked')).toBe(true);
    expect(book.flags.has('errand:paid')).toBe(true);
    expect([held('lodge-ribbon') - ribbons, held('amber-resin') - resin]).toEqual([3, 4]);
    send(`miller${TALKED_ACT}`);
    for (let tick = 0; tick < 180; tick++) live.step([]); // past the page's 120-tick hold: the server's word is what stays
    expect(book.flags.has('errand:paid')).toBe(true);
    expect([held('lodge-ribbon') - ribbons, held('amber-resin') - resin], 'paid once').toEqual([3, 4]);
  } finally { live.dispose(); }
});
