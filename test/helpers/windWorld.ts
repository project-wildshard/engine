// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { encounterRows } from '../../src/shared/engine/sim/encounterRows';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { actRoutes } from '../../src/shared/engine/sim/actRoutes';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import { lendWindBrain, type WindBrainLoan } from '../../src/server/game/boss/windEliteNative';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { productWindRows, windBrain, type WindRows } from './windLawReference';
import { expectSame, PlayStopped, STOOD, type PlayCut } from './sameWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite (Qyran) in a room, from its product, flown by its old law and by the
// same law as a lent brain (test/encounter-brain-wind-world.test.ts lends the TS reference, -as the AS law), tick for
// tick through a storm: he rises, soars, tells, stoops and misses, grounds, takes hits (head and wing), stoops and
// strikes, goes into phase two, leashes home, and falls; the brain's world is saved mid-fight and stood again.
let rapier: Rapier | undefined;
const ID = 'qyran';
/** The wind rows the pinned product carries. */
export async function windRows(): Promise<WindRows> { return productWindRows(await loadHeadlessFolder(builtFolder('nalati-grasslands'))); }
/** The program a world lends its wind brain: its rows in, the loan's program out. */
export type LentWind = (rows: WindRows) => WindBrainLoan['program'];
async function nalati(lent: LentWind | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rows = lent === undefined ? undefined : await productWindRows(product);
  const unlend = lent !== undefined && rows !== undefined ? lendWindBrain(ID, () => ({ brain: windBrain(rows, 'qyran.wind'), program: lent(rows) })) : () => undefined;
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const eagleOf = (host: SimHost) => [...host.entities.values()].find(actor => actor.kind === 'eagle') ?? null;
const lead = (host: SimHost) => leadPlayer(host);
const stand = (host: SimHost, x: number, z: number): void => { const player = lead(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };

/** What every world must hold alike after a tick: Qyran's row, every body, the streams, the player and what was said. */
function observe(resident: NativeHeadlessResident) {
  const { host } = resident, player = lead(host);
  return { tick: host.state.tick, row: encounterRows(host).get(`encounter:${ID}`)?.(), bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
    rng: host.rng.snapshot(), feet: player.position.toArray(), health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]) };
}

/** A restored world beside its source: the row's banners and signatures are moments counted, no part of a save
 *  (EliteCore), so a restored lair counts afresh. */
const unsaved = (seen: ReturnType<typeof observe>, said: boolean) => ({ ...seen, row: seen.row === undefined ? undefined : { ...seen.row, banners: 0, signatures: 0 },
  said: said ? seen.said : [] });

/** The plays: `fight` (the storm's whole fight: tells, a stoop that grounds him, arrows, a stoop that strikes, phase two,
 *  then far off: he leashes home, and back: he falls), `leash` (from the opening straight to the leash and the fall). */
export type WindPlay = 'fight' | 'leash';

/** The storm's fight in every world, tick for tick; its story. `lent`: the brain lent to the pinned product; or none,
 *  with `folders` naming an off build (old law) and an on build (its own brain). `across`: the save is the old law's, stood
 *  under the brain. */
export async function windWorld(lent: LentWind | undefined, folders: { readonly old?: string; readonly brain?: string } = {}, across = false, cut: PlayCut = {}, play: WindPlay = 'fight') {
  const old = await nalati(undefined, undefined, folders.old);
  let brain = cut.start === undefined ? await nalati(lent, undefined, folders.brain) : undefined;
  let restored: NativeHeadlessResident | undefined, savedAt = -1, tick = 0;
  const story = { stoops: 0, struck: 0, grounded: 0, tells: 0, phase2: false, leashed: false, fell: false, ticks: 0, savedAt: -1 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, ...(brain === undefined ? [] : [brain]), ...(restored === undefined ? [] : [restored])];
    const all = (act: (host: SimHost) => void): void => { for (const { host } of worlds()) act(host); };
    const step = async (save = false): Promise<void> => {
      for (const { host } of worlds()) host.step();
      tick++;
      const a = observe(old);
      for (const [name, args] of a.said) {
        if (name === `elite.moment:${ID}`) { const [moment] = args ?? []; if (moment === 6) story.grounded++; if (moment === 7) story.tells++; }
      }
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
      all(host => { stand(host, 180, 40); actRoutes(host).climate?.({ op: 'force', name: 'storm', at: 0.1 }); });
      for (let i = 0; i < 2400 && eagleOf(old.host) === null; i++) await step();
      const eagle = eagleOf(old.host);
      if (eagle === null) throw new Error('No storm brought him');
      for (let i = 0; i < 300; i++) await step();
      // chase him 30 m off: he engages, tells, stoops at where you were and grounds; saved mid-fight
      const row = () => encounterRows(old.host).get(`encounter:${ID}`)?.();
      if (play === 'leash') {
        // J295 (lane f114): the leash on its own, from the opening: run far off at once and he leashes home; once home,
        // back beside his lair, and he falls (the fight's own leash comes 2,700 ticks in, past a file's share of CI)
        all(host => { stand(host, 180 + 260, 85); });
        for (let i = 0; i < 2400; i++) {
          await step();
          if (row()?.state === 'leash') story.leashed = true;
          else if (story.leashed) break;
        }
        expect(story.leashed).toBe(true);
        all(host => { stand(host, 180 + 40, 85); });
        for (let i = 0; i < 300 && row()?.state !== 'engaged'; i++) await step();
        for (let i = 0; i < 30; i++) await step();
        all(host => { const body = eagleOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 5000, point: body.position.clone(), dir: new Vector3(0, -1, 0) }); });
        for (let i = 0; i < 60; i++) await step();
        story.fell = row()?.state === 'dead';
      } else {
        // saved as the tell runs (the line mid-draw), then stood again beside the brain's own world
        for (let i = 0; i < 1800 && story.grounded === 0; i++) {
          const at = eagle.position.clone();
          all(host => { stand(host, at.x + 30, at.z); });
          await step(story.tells > 0 && row()?.state === 'engaged');
        }
        expect(story.grounded).toBeGreaterThan(0);
        // grounded: an arrow to his wing, then to his head (every grounded hit there is whole)
        const hit = (point: Vector3, amount: number): void => {
          all(host => { const body = eagleOf(host); if (body === null) throw new Error('No eagle'); host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount, point: point.clone(), dir: new Vector3(0, -1, 0) }); });
        };
        hit(eagle.position.clone().add(new Vector3(.6, .2, 0)), 20);
        await step();
        const head = eagle.headWorld(new Vector3());
        hit(head, 30);
        for (let i = 0; i < 60; i++) await step();
        // stay put beside him: a stoop that strikes and throws
        const hp = lead(old.host).health.attributes.health;
        all(host => { stand(host, eagle.position.x + 6, eagle.position.z); });
        for (let i = 0; i < 1500 && lead(old.host).health.attributes.health === hp; i++) {
          const at = lead(old.host).position.clone();
          all(host => { stand(host, at.x, at.z); });
          await step();
        }
        story.struck = hp - lead(old.host).health.attributes.health;
        expect(story.struck).toBeGreaterThan(0);
        for (let i = 0; i < 240; i++) await step();
        // below half: phase two (shorter tells, higher cruise)
        for (let i = 0; i < 60 && eagle.hp > eagle.maxHp * .45; i++) { hit(eagle.position.clone(), eagle.maxHp / 20); await step(); }
        story.phase2 = eagle.hp <= eagle.maxHp * .5;
        expect(story.phase2).toBe(true);
        for (let i = 0; i < 900; i++) { const at = eagle.position.clone(); all(host => { stand(host, at.x + 20, at.z + 10); }); await step(); }
        // run far off: he leashes home
        all(host => { stand(host, 180 + 260, 85); });
        for (let i = 0; i < 600; i++) { await step(); if (row()?.state === 'leash') story.leashed = true; }
        // back, and he falls
        all(host => { stand(host, 180 + 40, 85); });
        for (let i = 0; i < 300; i++) await step();
        all(host => { const body = eagleOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 5000, point: body.position.clone(), dir: new Vector3(0, -1, 0) }); });
        for (let i = 0; i < 120; i++) await step();
        story.fell = row()?.state === 'dead';
      }
    } catch (error) { if (!(error instanceof PlayStopped)) throw error; }
    story.ticks = tick; story.savedAt = savedAt;
    if (play === 'fight' && cut.start === undefined) expect(savedAt).toBeGreaterThan(0);
    return story;
  } finally { restored?.dispose(); brain?.dispose(); old.dispose(); }
}
