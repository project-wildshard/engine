import { EncounterPatrolSchema, PatrolViewSchema } from '@wildshard/format/encounterRows';
import { afterEach, expect, test, vi } from 'vitest';
import { Bone, BoxGeometry, BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Skeleton, SkinnedMesh, Vector3, type Vector2 } from 'three';
import * as v from 'valibot';
import { Scope } from '../src/shared/engine/app/scope';
import { app } from '../src/client/engine/app/runtime';
import type { Game } from '../src/client/engine/core/Game';
import type { Player } from '../src/client/engine/player/Player';
import type { Forest } from '../src/client/engine/world/trees/Forest';
import type { SkyRig } from '../src/client/engine/world/skyRig';
import { bindFlatTerrain } from '@wildshard/engine/test/terrain';
import { CueDirector } from '../src/client/game/audio/cueDirector';
import { lendLooks } from '../src/client/game/shardfile/lentLooks';
import { PatrolEncounterView } from '../src/client/game/boss/encounterView';
import { liveNight as nightInput } from './fixtures/livePlains';
import {withWeatherWitness} from './fixtures/weatherInlineWitness';

const night=withWeatherWitness(nightInput);

// Alternate-data fixture only: lantern wraiths, a warden and declared looks/cues.
// This grants no second-shard credit to the native patrol adapter.
const view = v.parse(PatrolViewSchema, { looks: { scout: 'orchard-scout', warden: 'orchard-warden', hush: 'orchard-hush' }, quietLook: 'hush', quietScale: 2,
  figure: { bone: 'saddle' }, seat: [0, 1, 0], states: { fade: 'fade', dying: 'dying', dead: 'dead' },
  cues: { form: 'cue.orchard.form', tear: 'cue.orchard.tear', loose: 'cue.orchard.loose', hurt: 'cue.orchard.hurt', impact: 'cue.orchard.impact' },
  lift: { form: 0.5, loose: 0.2 }, trail: { cue: 'cue.orchard.trail', rate: 0, back: 1 }, aim: 'aim', damage: 7,
  targets: [{ at: [0, 1.5, 0], radius: 0.3, head: true }],
  arrow: { geometry: { data: new BufferGeometry().copy(new BoxGeometry(0.02, 0.02, 0.5)).toJSON().data }, colour: [1, 0.8, 0.3], renderOrder: 9, length: 0.5, gravity: 4, drag: 0, windCoupling: 0, bury: 0, recover: 0,
    maxFlying: 4, maxStuck: 0, stick: false, hitsAnimals: false, puffs: false, hurtsPlayer: { radius: 0.4, height: 1.8 } } });
const patrol = { ...v.parse(EncounterPatrolSchema,night.patrol), actors: { kind: 'orchard-watch', variant: 'scout', leader: 'warden', count: 2, herd: -2,
  player: { x: 'px', z: 'pz' }, target: { x: 'tx', z: 'tz' }, steering: { tx: 'tx', tz: 'tz', v: 'v', turn: 'turn' } } };
const ids = ['form', 'tear', 'loose', 'hurt', 'impact', 'trail'].map(id => `cue.orchard.${id}`);

function body(id: string, x: number, z: number, yaw: number, variant: string) {
  const saddle = new Bone(); saddle.name = 'saddle';
  const mesh = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial()); mesh.add(saddle); mesh.bind(new Skeleton([saddle]));
  return { entityId: id, kind: 'orchard-watch', position: new Vector3(x, 0, z), yaw, variant, herd: 0, alive: true, hidden: false, scale: 1, mesh,
    mem: {} as Record<string, number>, applyDamage: () => false, damageFor: () => 0 };
}
type Body = ReturnType<typeof body>;

let restore = (): void => undefined;
afterEach(() => { restore(); vi.restoreAllMocks(); });

function orchard() {
  restore = bindFlatTerrain({ heightAt: () => 2 });
  const scope = new Scope('orchard-watch'), scene = new Scene(), game = {} as Game;
  // the watch's looks lend one copy per rider material (each with its own fade)
  lendLooks(scope, { materials: new Map(['orchard-scout', 'orchard-warden', 'orchard-hush'].map(id => [id, new MeshBasicMaterial()])), setParam: () => undefined,
    setTexture: () => undefined, bindMeshMap: () => new MeshBasicMaterial(), instance: () => ({ material: new MeshBasicMaterial(), setParam: () => undefined }) });
  Object.defineProperties(game, { levelScope: { value: scope }, app: { value: app }, scene: { value: scene }, camera: { value: new PerspectiveCamera(60) },
    renderer: { value: { getDrawingBufferSize: (out: Vector2) => out.set(800, 600) } } });
  const player = { position: new Vector3(0, 2, 30) } as Player, cues = new CueDirector(game, { version: 1, fields: [], rows: ids.map(id => ({ id, vfx: [] })) });
  const heard: { id: string; at: number[] }[] = [];
  vi.spyOn(cues, 'cue').mockImplementation((id, at) => { heard.push({ id, at: at.toArray() }); });
  const figure = new BoxGeometry(0.4, 1, 0.4), models: string[] = [];
  const watch = new PatrolEncounterView<Body>({ patrol, view },
    { game, sky: {} as SkyRig, player, forest: {} as Forest, cues, figures: { scout: figure, warden: figure, hush: figure } });
  watch.attachActors({ factory: { model: (kind, variant) => { models.push(`${kind}/${variant}`); } } });
  return { watch, heard, models, scene, player, scope };
}
const say = (heard: { id: string; at: number[] }[]) => ({ cue: (id: string, at: Vector3) => { heard.push({ id, at: at.toArray() }); } });

test('a row rider wears its own look and figure, and a quiet one (grown past its kind) the quiet look', () => {
  const { watch, heard, models } = orchard();
  expect(models).toEqual(['orchard-watch/scout']);
  const warden = { ...body('row-warden', 0, 0, 0, 'warden'), rowDriven: true }, quiet = { ...body('row-quiet', 5, 6, 0, 'scout'), rowDriven: true, scale: 2 };
  watch.showRows('orchard-watch', [warden, quiet], 0.05, say(heard));
  expect(warden.mesh.material).toHaveProperty('name', 'orchard-warden');
  const figure = warden.mesh.skeleton.getBoneByName('saddle')?.children[0];
  expect(figure).toBeInstanceOf(Mesh); expect(figure?.name).toBe('orchard-warden-figure');
  warden.mesh.castShadow = true; expect(warden.mesh.castShadow).toBe(false);
  expect(quiet.mesh.material).toHaveProperty('name', 'orchard-hush');
  expect(heard.filter(row => row.id === 'cue.orchard.form').map(row => row.at[1])).toEqual([2.5, 2.5]);
});

test('on the wire a page draws a gallop behind a body that is up, and tears only what the server says', () => {
  const { watch, heard } = orchard(), up = body('row-up', 0, 0, 0, 'scout'), down = body('row-down', 9, 0, 0, 'scout');
  down.alive = false;
  const rows = [{ ...up, rowDriven: true }, { ...down, rowDriven: true }];
  vi.spyOn(app.rng, 'stream').mockReturnValue({ next: () => -1 } as ReturnType<typeof app.rng.stream>); // under any rate, this fixture's 0 too
  watch.showRows('orchard-watch', rows, 0.05, say(heard));
  watch.showRows('orchard-watch', rows, 0.05, say(heard));
  expect(heard.filter(row => row.id === 'cue.orchard.form')).toHaveLength(2);
  expect(heard.filter(row => row.id === 'cue.orchard.trail')).toHaveLength(2);
  expect(heard.some(row => row.id === 'cue.orchard.tear')).toBe(false);
  watch.hearTear([1, 2, 3], say(heard));
  expect(heard.at(-1)).toEqual({ id: 'cue.orchard.tear', at: [1, 2, 3] });
});

test('final-sweep: a page flies the server\'s arrows and stands, lines up or dissolves no rider of its own', () => {
  const { watch, heard, player } = orchard(), up = body('row-up', 0, 0, 0, 'scout');
  watch.hearShot([0, 1, 0, 0, 0, 10]); watch.flyRows(0.05);
  expect(watch.arrows.inFlight).toBe(1); expect(heard.map(row => row.id)).toContain('cue.orchard.loose');
  vi.spyOn(watch.arrows, 'update').mockImplementation(() => { watch.arrows.onPlayerHit?.(player.position, new Vector3(0, 0, 1)); });
  watch.flyRows(0.05); expect(heard.map(row => row.id)).toContain('cue.orchard.hurt');
  // the server's patrol owns its riders' joint targets: a page's ray keeps the body's own hit
  const own = { animal: up, point: new Vector3(), distance: 3, headshot: false };
  expect(watch.target(new Vector3(0, 1.5, -5), new Vector3(0, 0, 1), 50, null)).toBeNull();
  expect(watch.target(new Vector3(0, 1.5, -5), new Vector3(0, 0, 1), 50, own)).toBe(own);
  expect(watch.killsTonight).toBe(0);
  expect(() => watch.spawnRider({ x: 0, z: 0, yaw: 0 })).toThrow('a page stands, lines up or dissolves no rider');
  expect(() => watch.spawnLine({ at: 0 })).toThrow('a page stands, lines up or dissolves no rider');
  expect(() => { watch.dissolve(up); }).toThrow('a page stands, lines up or dissolves no rider');
});

test('view rows refuse a look without its figure', () => {
  const { scope } = orchard(), game = {} as Game;
  Object.defineProperties(game, { levelScope: { value: scope }, app: { value: app }, scene: { value: new Scene() } });
  expect(() => new PatrolEncounterView<Body>({ patrol, view },
    { game, sky: {} as SkyRig, player: { position: new Vector3() } as Player, forest: {} as Forest, cues: {} as CueDirector, figures: {} })).toThrow('figure');
});
