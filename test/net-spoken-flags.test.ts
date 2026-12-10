// meta QA 12-01 row 4 (t24's zone reviews, at Jake's request): staging reverted Pine Hollow's `talked:ranger` and
// `errand:asked` a second after the page set them, so the main quest never started. A quest host's talk reads on the page and
// the page sends what it raised as `story:<flag>`; only the chapters answered `story`, so the server dropped it. The server now
// takes a flag the line of a speaker the player stands at sets, and the flag stays.
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { questBooks } from '../src/shared/engine/quest/players';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { STORY_ACT } from '../src/shared/engine/net/acts';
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

test('a page\'s finished talk raises its flag on the server, and it stays', { timeout: 120_000 }, async () => {
  const { live, directory } = await pine();
  try {
    const { host } = live, lead = leadPlayer(host), book = questBooks(host).of(lead.id);
    let seq = 0;
    const say = (flag: string): void => { seq++; live.step([], undefined, new Map([[lead.id, [{ kind: 'interact', seq, id: `${STORY_ACT}${flag}` }]]]) as never); };
    const stand = (at: { x: number; z: number }): void => { lead.position.set(at.x, host.groundHeightAt(at.x, at.z) + 0.1, at.z); lead.motor.resetAt(lead.position); };
    const hale = speaker(directory, 'npc-ranger'), miller = speaker(directory, 'npc-miller');
    stand({ x: hale.x + 60, z: hale.z + 60 });
    say('talked:ranger');
    expect(book.flags.has('talked:ranger'), 'not from across the map').toBe(false);
    stand(hale);
    say('errand:asked');
    expect(book.flags.has('errand:asked'), 'only what this talk offers').toBe(false);
    say('talked:ranger');
    expect(book.flags.has('talked:ranger')).toBe(true);
    for (let tick = 0; tick < 180; tick++) live.step([]); // past the page's 120-tick hold: the server's word is what stays
    expect(book.flags.has('talked:ranger')).toBe(true);
    stand(miller);
    say('errand:asked');
    for (let tick = 0; tick < 180; tick++) live.step([]);
    expect(book.flags.has('errand:asked')).toBe(true);
  } finally { live.dispose(); }
});
