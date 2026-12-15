// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { encounterRows } from '../../src/shared/engine/sim/encounterRows';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { lendEliteBrain, type EliteBrainLoan } from '../../src/server/game/elites/eliteBrain';
import { HERD_VIEWS } from '../../src/server/game/elites/eliteHerdBrain';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { herdBrain } from './herdLawReference';
import { expectSame, PlayStopped, STOOD, type PlayCut } from './sameWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq (the stallion of the herd the native groups keep) in a room, from
// its product, run by his old projection and by the same law as a lent brain (test/encounter-brain-herd-*.test.ts lend
// the TS reference, -as the AS law), tick for tick: he warns, displays (his lane and signature) and charges; shot under
// half he goes into phase two and leads his herd off; under a quarter he is beaten. Each play is its own test (the J295
// budget): `play` names the part of the story run, after the common opening.
let rapier: Rapier | undefined;
const ID = 'argymaq';
/** The program a world lends argymaq's brain. */
export type LentHerd = EliteBrainLoan['program'];
async function nalati(lent: LentHerd | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const unlend = lent === undefined ? () => undefined : lendEliteBrain(ID, () => ({ brain: herdBrain('argymaq.law'), program: lent }));
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const stallionOf = (host: SimHost) => [...host.entities.values()].find(actor => actor.kind === ID && actor.variant === 'stallion') ?? null;
const lead = (host: SimHost) => leadPlayer(host);
const stand = (host: SimHost, x: number, z: number): void => { const player = lead(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };

/** What every world must hold alike after a tick: his row, every body, the streams, the player and what was said. */
function observe(resident: NativeHeadlessResident) {
  const { host } = resident, player = lead(host);
  return { tick: host.state.tick, row: encounterRows(host).get(`encounter:${ID}`)?.(), bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
    rng: host.rng.snapshot(), feet: player.position.toArray(), health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]) };
}
/** A restored world beside its source: banners and signatures are moments counted, no part of a save. */
const unsaved = (seen: ReturnType<typeof observe>, said: boolean) => ({ ...seen, row: seen.row === undefined ? undefined : { ...seen.row, banners: 0, signatures: 0 },
  said: said ? seen.said : [] });

/** Count the effects a lent program writes (its `lead` views), for the story. */
export function counted(program: BrainProgram, seen: { leads: number }): BrainProgram {
  const lead = HERD_VIEWS.indexOf('lead');
  return { prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    for (let i = 0; out.values[`verb.${String(i)}`] !== undefined; i++) if (out.values[`verb.${String(i)}`] === BRAIN_VERBS.view && out.values[`verb.${String(i)}.1`] === lead) seen.leads++;
    return out;
  } };
}

/** The plays: `display` (the opening: he warns and displays, saved mid-lane; he charges), `beaten` (phase two: he leads
 *  his herd off, saved mid-run; then beaten). */
export type HerdPlay = 'display' | 'beaten';

/** argymaq's fight in every world, tick for tick; its story. `lent`: the brain lent to the pinned product; or none, with
 *  `folders` naming an off build (old projection) and an on build (his own brain). `across`: the save is the old
 *  projection's, stood under the brain. */
export async function herdWorld(lent: LentHerd | undefined, play: HerdPlay, folders: { readonly old?: string; readonly brain?: string } = {}, across = false, cut: PlayCut = {}) {
  const old = await nalati(undefined, undefined, folders.old);
  let brain = cut.start === undefined ? await nalati(lent, undefined, folders.brain) : undefined;
  let restored: NativeHeadlessResident | undefined, savedAt = -1, tick = 0;
  const story = { lanes: 0, signatures: 0, phase2: false, beaten: false, ticks: 0, savedAt: -1 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, ...(brain === undefined ? [] : [brain]), ...(restored === undefined ? [] : [restored])];
    const all = (act: (host: SimHost) => void): void => { for (const { host } of worlds()) act(host); };
    const row = () => encounterRows(old.host).get(`encounter:${ID}`)?.();
    const step = async (save = false): Promise<void> => {
      for (const { host } of worlds()) host.step();
      tick++;
      const a = observe(old);
      for (const [name, args] of a.said) if (name === `elite.lane:${ID}` && (args?.length ?? 0) > 0) story.lanes++;
      if (brain === undefined) {
        // the cut's start: the brain's world stands from the old world's save, a room saved before the switch
        if (tick >= (cut.start ?? 0)) {
          brain = await nalati(lent, serializeSimSnapshot(snapshotSimHostBytes(old.host)), folders.brain);
          expectSame(unsaved(observe(brain), false), unsaved(a, false), 'stood at the cut');
        }
      } else {
        const b = observe(brain);
        if (cut.start === undefined) expectSame(b, a, `tick ${String(tick)}`);
        else expectSame(unsaved(b, true), unsaved(a, true), `tick ${String(tick)}`);
        if (restored !== undefined) {
          expectSame(unsaved(observe(restored), true), unsaved(b, true), `restored ${String(tick)}`);
          // played on alike for STOOD ticks, the restored world retires and the play goes on in two worlds (J295)
          if (tick - savedAt >= STOOD) { restored.dispose(); restored = undefined; }
        }
        if (save && savedAt < 0) {
          savedAt = tick;
          // `across`: the old world's own save (a room saved before the switch) stands under the brain
          restored = await nalati(lent, serializeSimSnapshot(snapshotSimHostBytes((across ? old : brain).host)), folders.brain);
          expectSame(unsaved(observe(restored), false), unsaved(b, false), 'restored as saved');
        }
      }
      if (cut.stop !== undefined && tick >= cut.stop) throw new PlayStopped(`stopped at ${String(tick)}`);
    };
    try {
      const horse = stallionOf(old.host);
      if (horse === null) throw new Error('No argymaq stallion');
      const hp = () => lead(old.host).health.attributes.health;
      const heal = (): void => { all(host => { const health = lead(host).health; health.attributes.health = health.attributes.maxHealth ?? 100; }); };
      const shoot = (amount: number): void => {
        all(host => { const body = stallionOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount, point: body.position.clone(), dir: new Vector3(0, -1, 0) }); });
      };
      // the opening: standing 16 m off him, facing his herd; he warns, then displays (a lane and his signature)
      const near = (metres: number): void => { const at = horse.position.clone(); all(host => { stand(host, at.x + metres, at.z); }); };
      near(16);
      for (let i = 0; i < 1200 && story.lanes === 0; i++) { await step(); if (hp() < 40) heal(); }
      expect(story.lanes).toBeGreaterThan(0);
      if (play === 'display') {
        // saved mid-lane; then up close, so he charges
        await step(true);
        for (let i = 0; i < 1800; i++) { if (i % 30 === 0) near(6); await step(); if (hp() < 40) heal(); }
      } else {
        // under half: phase two, he leads the herd off (every 8 s while engaged); saved mid-run; then under a quarter, beaten
        for (let i = 0; i < 40 && horse.hp > horse.maxHp * .45; i++) { shoot(horse.maxHp / 20); await step(); }
        story.phase2 = horse.hp <= horse.maxHp * .5;
        expect(story.phase2).toBe(true);
        for (let i = 0; i < 1200; i++) { if (i % 60 === 0) near(14); await step(i === 400); if (hp() < 40) heal(); }
        for (let i = 0; i < 40 && horse.hp >= horse.maxHp * .25; i++) { shoot(horse.maxHp / 20); await step(); }
        for (let i = 0; i < 300; i++) { await step(); if (hp() < 40) heal(); }
      }
    } catch (error) { if (!(error instanceof PlayStopped)) throw error; }
    // read after the play, so a cut play's story reads as far as it went
    const horse = stallionOf(old.host);
    story.beaten = play === 'beaten' && horse !== null && horse.hp < horse.maxHp * .25;
    story.signatures = row()?.signatures ?? 0;
    story.ticks = tick; story.savedAt = savedAt;
    return story;
  } finally { restored?.dispose(); brain?.dispose(); old.dispose(); }
}
