// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { encounterRows } from '../../src/shared/engine/sim/encounterRows';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import { lendEliteBrain, type EliteBrainLoan } from '../../src/server/game/elites/eliteBrain';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { pouncerBrain, productPouncerRows, type PouncerRows } from './pouncerLawReference';
import { expectSame, PlayStopped, STOOD, type PlayCut } from './sameWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars (the pouncer) in a room, from its product, run by its old kernel and
// by the same law as a lent brain (test/encounter-brain-pouncer-*.test.ts lend the TS reference, -as the AS law), tick
// for tick: he wakes, stalks, tells and leaps (a pounce that strikes and throws, one that misses and opens him), takes
// hits (his open head), swipes, goes into phase two (a ledge retreat), leashes home and falls. Each play is its own test
// (the J295 budget): `play` names the part of the story run, after the common opening.
let rapier: Rapier | undefined;
const ID = 'aqbars';
/** Aqbars' rows the pinned product carries. */
export async function pouncerRows(): Promise<PouncerRows> { return productPouncerRows(await loadHeadlessFolder(builtFolder('nalati-grasslands'))); }
/** The program a world lends Aqbars' brain: its rows in, the loan's program out. */
export type LentPouncer = (rows: PouncerRows) => EliteBrainLoan['program'];
async function nalati(lent: LentPouncer | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rows = lent === undefined ? undefined : await productPouncerRows(product);
  const unlend = lent !== undefined && rows !== undefined ? lendEliteBrain(ID, () => ({ brain: pouncerBrain(rows, 'aqbars.law'), program: lent(rows) })) : () => undefined;
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const leopardOf = (host: SimHost) => [...host.entities.values()].find(actor => actor.kind === 'leopard' && actor.variant === ID) ?? null;
const lead = (host: SimHost) => leadPlayer(host);
const stand = (host: SimHost, x: number, z: number): void => { const player = lead(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };

/** What every world must hold alike after a tick: Aqbars' row, every body, the streams, the player and what was said. */
function observe(resident: NativeHeadlessResident) {
  const { host } = resident, player = lead(host);
  return { tick: host.state.tick, row: encounterRows(host).get(`encounter:${ID}`)?.(), bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
    rng: host.rng.snapshot(), feet: player.position.toArray(), health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]) };
}
/** A restored world beside its source: banners and signatures are moments counted, no part of a save. */
const unsaved = (seen: ReturnType<typeof observe>, said: boolean) => ({ ...seen, row: seen.row === undefined ? undefined : { ...seen.row, banners: 0, signatures: 0 },
  said: said ? seen.said : [] });

/** The plays: `pounce` (the opening, a pounce that strikes, one that misses, his open head, saved mid-tell), `swipe` (in
 *  close: his swipes, phase two and a ledge retreat), `leash` (run off and back, then his fall). */
export type PouncerPlay = 'pounce' | 'swipe' | 'leash';

/** Aqbars' fight in every world, tick for tick; its story. `lent`: the brain lent to the pinned product; or none, with
 *  `folders` naming an off build (old kernel) and an on build (its own brain). `across`: the save is the old kernel's,
 *  stood under the brain. */
export async function pouncerWorld(lent: LentPouncer | undefined, play: PouncerPlay, folders: { readonly old?: string; readonly brain?: string } = {}, across = false, cut: PlayCut = {}) {
  const old = await nalati(undefined, undefined, folders.old);
  let brain = cut.start === undefined ? await nalati(lent, undefined, folders.brain) : undefined;
  let restored: NativeHeadlessResident | undefined, savedAt = -1, tick = 0;
  const story = { tells: 0, opened: 0, struck: 0, swipes: 0, phase2: false, perched: false, leashed: false, fell: false, ticks: 0, savedAt: -1 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, ...(brain === undefined ? [] : [brain]), ...(restored === undefined ? [] : [restored])];
    const all = (act: (host: SimHost) => void): void => { for (const { host } of worlds()) act(host); };
    const row = () => encounterRows(old.host).get(`encounter:${ID}`)?.();
    const step = async (save = false): Promise<void> => {
      for (const { host } of worlds()) host.step();
      tick++;
      const a = observe(old);
      for (const [name, args] of a.said) {
        if (name === `elite.moment:${ID}`) { const [moment] = args ?? []; if (moment === 0) story.opened++; if (moment === 1) story.tells++; }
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
      const leopard = leopardOf(old.host);
      if (leopard === null) throw new Error('No Aqbars');
      const hp = () => lead(old.host).health.attributes.health;
      const heal = (): void => { all(host => { const health = lead(host).health; health.attributes.health = health.attributes.maxHealth ?? 100; }); };
      // the opening: stand 20 m off his lair; he wakes and stalks
      const { x: lx, z: lz } = leopard.position;
      all(host => { stand(host, lx + 20, lz); });
      for (let i = 0; i < 120; i++) await step();
      if (play === 'pounce') {
        // stay put: he tells; saved mid-tell, the tick after his growl; the leap lands where you stood and throws you
        for (let i = 0; i < 1500 && story.tells === 0; i++) await step();
        await step(true);
        for (let i = 0; i < 150; i++) await step();
        // 10 m off: a second tell, which you step out of; the leap misses and he opens; an arrow to his head
        const near = leopard.position.clone();
        all(host => { stand(host, near.x + 10, near.z); });
        for (let i = 0; i < 1500 && story.tells < 2; i++) await step();
        const at = lead(old.host).position.clone();
        all(host => { stand(host, at.x + 6, at.z + 6); });
        for (let i = 0; i < 300 && story.opened === 0; i++) await step();
        expect(story.opened).toBeGreaterThan(0);
        await step();
        const head = leopard.headWorld(new Vector3());
        all(host => { const body = leopardOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 10, point: head.clone(), dir: new Vector3(0, -1, 0) }); });
        for (let i = 0; i < 240; i++) await step();
      } else if (play === 'swipe') {
        // close in beside him: he swipes; below half, phase two: a swipe that ends on a ledge
        for (let i = 0; i < 1200; i++) {
          const at = leopard.position.clone();
          all(host => { stand(host, at.x + 1.5, at.z); });
          const before = hp();
          await step();
          if (hp() < before) story.swipes++;
          if (story.swipes >= 2) break;
          if (hp() < 40) heal();
        }
        expect(story.swipes).toBeGreaterThan(0);
        for (let i = 0; i < 40 && leopard.hp > leopard.maxHp * .45; i++) {
          all(host => { const body = leopardOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount: body.maxHp / 20, point: body.position.clone(), dir: new Vector3(0, -1, 0) }); });
          await step();
        }
        story.phase2 = leopard.hp <= leopard.maxHp * .5;
        expect(story.phase2).toBe(true);
        for (let i = 0; i < 1500; i++) {
          const at = leopard.position.clone();
          all(host => { stand(host, at.x + 1.5, at.z); });
          await step(story.swipes > 0 && restored === undefined && i === 200);
          if (hp() < 40) heal();
          if (leopard.position.y - old.host.groundHeightAt(leopard.position.x, leopard.position.z) > 1.5) story.perched = true;
        }
      } else {
        // lure him west, 40 m ahead (J295: 12 m took 1,610 ticks), past his leash; saved as he turns for home; then back
        // beside him, and he falls
        let leashAt = -1;
        for (let i = 0; i < 3000 && leashAt < 0; i++) {
          const at = leopard.position.clone();
          all(host => { stand(host, at.x - 40, at.z); });
          await step();
          if (row()?.state === 'leash') { story.leashed = true; leashAt = i; }
          if (hp() < 40) heal();
        }
        expect(story.leashed).toBe(true);
        for (let i = 0; i < 600 && row()?.state === 'leash'; i++) await step(i === 30);
        for (let i = 0; i < 300; i++) { const at = leopard.position.clone(); all(host => { stand(host, at.x + 3, at.z); }); await step(); if (hp() < 40) heal(); }
        all(host => { const body = leopardOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 5000, point: body.position.clone(), dir: new Vector3(0, -1, 0) }); });
        for (let i = 0; i < 120; i++) await step();
        story.fell = row()?.state === 'dead';
      }
    } catch (error) { if (!(error instanceof PlayStopped)) throw error; }
    story.ticks = tick; story.savedAt = savedAt;
    return story;
  } finally { restored?.dispose(); brain?.dispose(); old.dispose(); }
}
