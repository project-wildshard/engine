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
import { howlerBrain, productHowlerRows, type HowlerRows } from './howlerLawReference';
import { expectSame, PlayStopped, STOOD, type PlayCut } from './sameWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori (the howler) in a room, from its product, run by her old kernel and
// by the same law as a lent brain (test/encounter-brain-howler-*.test.ts lend the TS reference, -as the AS law), tick
// for tick: she wakes and holds off, howls (a howl that closes and draws the pack's next, one broken by a hit), takes an
// arrow, goes into phase two (the pack regroups, she hunts and bites), leashes home and falls. Each play is its own test
// (the J295 budget): `play` names the part of the story run, after the common opening.
let rapier: Rapier | undefined;
const ID = 'kokbori';
/** Kokbori's rows the pinned product carries. */
export async function howlerRows(): Promise<HowlerRows> { return productHowlerRows(await loadHeadlessFolder(builtFolder('nalati-grasslands'))); }
/** The program a world lends Kokbori's brain: her rows in, the loan's program out. */
export type LentHowler = (rows: HowlerRows) => EliteBrainLoan['program'];
async function nalati(lent: LentHowler | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rows = lent === undefined ? undefined : await productHowlerRows(product);
  const unlend = lent !== undefined && rows !== undefined ? lendEliteBrain(ID, () => ({ brain: howlerBrain(rows, 'kokbori.law'), program: lent(rows) })) : () => undefined;
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const kokboriOf = (host: SimHost) => [...host.entities.values()].find(actor => actor.variant === ID) ?? null;
const lead = (host: SimHost) => leadPlayer(host);
const stand = (host: SimHost, x: number, z: number): void => { const player = lead(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };

/** What every world must hold alike after a tick: Kokbori's row, every body, the streams, the player and what was said. */
function observe(resident: NativeHeadlessResident) {
  const { host } = resident, player = lead(host);
  return { tick: host.state.tick, row: encounterRows(host).get(`encounter:${ID}`)?.(), bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
    rng: host.rng.snapshot(), feet: player.position.toArray(), health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]) };
}
/** A restored world beside its source: banners and signatures are moments counted, no part of a save. */
const unsaved = (seen: ReturnType<typeof observe>, said: boolean) => ({ ...seen, row: seen.row === undefined ? undefined : { ...seen.row, banners: 0, signatures: 0 },
  said: said ? seen.said : [] });

/** The plays: `howl` (the opening: a howl that closes, saved mid-howl; one an arrow breaks; an arrow from afar), `hunt`
 *  (phase two: the pack regroups, she hunts and bites, saved mid-fight), `leash` (run off and back, then her fall). */
export type HowlerPlay = 'howl' | 'hunt' | 'leash';
const MOMENT = { regrouped: 2, interrupted: 3, closed: 4, howl: 5 } as const;

/** Kokbori's fight in every world, tick for tick; its story. `lent`: the brain lent to the pinned product; or none, with
 *  `folders` naming an off build (old kernel) and an on build (her own brain). `across`: the save is the old kernel's,
 *  stood under the brain. */
export async function howlerWorld(lent: LentHowler | undefined, play: HowlerPlay, folders: { readonly old?: string; readonly brain?: string } = {}, across = false, cut: PlayCut = {}) {
  const old = await nalati(undefined, undefined, folders.old);
  let brain = cut.start === undefined ? await nalati(lent, undefined, folders.brain) : undefined;
  let restored: NativeHeadlessResident | undefined, savedAt = -1, tick = 0;
  const story = { howls: 0, closed: 0, broken: 0, regrouped: 0, bites: 0, phase2: false, leashed: false, fell: false, ticks: 0, savedAt: -1 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, ...(brain === undefined ? [] : [brain]), ...(restored === undefined ? [] : [restored])];
    const all = (act: (host: SimHost) => void): void => { for (const { host } of worlds()) act(host); };
    const row = () => encounterRows(old.host).get(`encounter:${ID}`)?.();
    const step = async (save = false): Promise<void> => {
      for (const { host } of worlds()) host.step();
      tick++;
      const a = observe(old);
      for (const [name, args] of a.said) {
        if (name !== `elite.moment:${ID}`) continue;
        const [moment] = args ?? [];
        if (moment === MOMENT.howl) story.howls++; if (moment === MOMENT.closed) story.closed++;
        if (moment === MOMENT.interrupted) story.broken++; if (moment === MOMENT.regrouped) story.regrouped++;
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
      // the opening: night (her rule), 26 m off her lair; she stands there and holds off
      const { lair } = await howlerRows();
      all(host => { void host.dayClock?.set('night'); stand(host, lair.x + 26, lair.z); });
      for (let i = 0; i < 600 && kokboriOf(old.host) === null; i++) await step();
      const wolf = kokboriOf(old.host);
      if (wolf === null) throw new Error(`No Kokbori: ${JSON.stringify(row())}`);
      const hp = () => lead(old.host).health.attributes.health;
      const heal = (): void => { all(host => { const health = lead(host).health; health.attributes.health = health.attributes.maxHealth ?? 100; }); };
      const shoot = (amount: number, from?: Vector3): void => {
        all(host => { const body = kokboriOf(host); if (body !== null) host.combat.hit({ source: lead(host).health, sourceTags: ['actor.player'], target: body.combatActor(), amount, point: (from ?? body.position).clone(), dir: new Vector3(0, -1, 0) }); });
      };
      for (let i = 0; i < 120; i++) { await step(); if (hp() < 40) heal(); }
      if (play === 'howl') {
        // stay put: she howls; saved mid-howl, the tick after it begins; the howl closes and the pack's next is drawn
        for (let i = 0; i < 2400 && story.howls === 0; i++) { await step(); if (hp() < 40) heal(); }
        expect(story.howls).toBeGreaterThan(0);
        await step(true);
        for (let i = 0; i < 1200 && story.closed === 0; i++) { await step(); if (hp() < 40) heal(); }
        expect(story.closed).toBeGreaterThan(0);
        // the next howl, broken by an arrow; then an arrow from afar (no melee)
        for (let i = 0; i < 2400 && story.howls < 2; i++) { await step(); if (hp() < 40) heal(); }
        for (let i = 0; i < 20; i++) await step();
        shoot(5, lead(old.host).position);
        for (let i = 0; i < 240; i++) { await step(); if (hp() < 40) heal(); }
        shoot(5);
        for (let i = 0; i < 120; i++) { await step(); if (hp() < 40) heal(); }
      } else if (play === 'hunt') {
        // below half: phase two, the pack regroups at her; she hunts you down and bites; saved mid-fight
        for (let i = 0; i < 40 && wolf.hp > wolf.maxHp * .45; i++) { shoot(wolf.maxHp / 20); await step(); }
        story.phase2 = wolf.hp <= wolf.maxHp * .5;
        expect(story.phase2).toBe(true);
        for (let i = 0; i < 1200; i++) {
          const before = hp();
          await step(i === 300);
          if (hp() < before) story.bites++;
          if (hp() < 40) heal();
        }
      } else {
        // lure her west, 40 m ahead (J295: 12 m took 1,050 ticks), past her leash; saved as she turns for home; then back
        // beside her, and she falls
        for (let i = 0; i < 40 && wolf.hp > wolf.maxHp * .45; i++) { shoot(wolf.maxHp / 20); await step(); }
        let leashAt = -1;
        for (let i = 0; i < 3000 && leashAt < 0; i++) {
          const at = wolf.position.clone();
          all(host => { stand(host, at.x - 40, at.z); });
          await step();
          if (row()?.state === 'leash') { story.leashed = true; leashAt = i; }
          if (hp() < 40) heal();
        }
        expect(story.leashed).toBe(true);
        for (let i = 0; i < 600 && row()?.state === 'leash'; i++) await step(i === 30);
        for (let i = 0; i < 300; i++) { const at = wolf.position.clone(); all(host => { stand(host, at.x + 3, at.z); }); await step(); if (hp() < 40) heal(); }
        shoot(5000);
        for (let i = 0; i < 120; i++) await step();
        story.fell = row()?.state === 'dead';
      }
    } catch (error) { if (!(error instanceof PlayStopped)) throw error; }
    story.ticks = tick; story.savedAt = savedAt;
    return story;
  } finally { restored?.dispose(); brain?.dispose(); old.dispose(); }
}
