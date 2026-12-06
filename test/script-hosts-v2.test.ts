// WASM-HOST H13: every numeric host runs an ABI v2 module beside its ABI v0 ones, through its own real class: the same
// guest (fixtures/numeric-ports) built for each ABI makes the same world, the same calls and the same continuation.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseMovers } from '@wildshard/format/movers';
import { expect, test } from 'vitest';
import { ScriptLane, ScriptDriver } from '../src/server/engine/script/lane';
import { ScriptComposition } from '../src/server/engine/script/composition';
import { DeclaredScriptWorld } from '../src/shared/engine/script/state';
import { ScriptHost } from '../src/shared/engine/script/host';
import { ScriptWorld, type ScriptEffect, type EffectTransaction } from '../src/shared/engine/script/effects';
import { scriptItemHook } from '../src/shared/engine/combat/items';
import { ClientScriptLane } from '../src/client/engine/script/client';
import { SpeciesScriptLane, SPECIES_SCRIPT_PHASE } from '../src/server/game/plugin/brain';
import { createMoverHost } from '../src/server/game/plugin/mover';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

const source = (name: string): string => readFileSync(new URL(`./fixtures/numeric-ports/${name}.as`, import.meta.url), 'utf8');
/** WASM-HOST H13: what each host made from the ABI v0 build of the same guest, recorded (sha256 of its JSON) before the
 * engine stopped running ABI v0, numbers to 10 digits. */
const V0_RECORDED = {
  lane: 'cccb7ccb80e0902d528f9ffa5f703b2c8fe35acabc639f70b5b8b20bfe37bc1c',
  composition: '55ba2273ec043fdfe946dac20ef974881813af4ddbac6d7f586f5b2df9c22369',
  items: '6e204d3b2266d7ffabf755dc67dee5fa71e13e5de3545a03e2a747177e149044',
  client: '83d8a6af4328d6ad89b654615cc98449673b61ad3f1bbd9545659dea69e53880',
  brain: 'a65d3518af6246f5d9abc7b494f7bf608f24c2c15e5b50ee5a93661df1847b6d',
  mover: '2f0f92ad66a72556c5960548af44c3378c9dc604e2498639f056423d6a708fae',
  elite: 'd666819c655254c1647c423e4ac06aba39661a59a885b5b24710e0f0d8e50a43',
} as const;
/** The sha256 of the value's JSON, numbers to 10 digits so a last-place difference between platforms cannot move it. */
const recorded = (value: unknown): string => createHash('sha256').update(JSON.stringify(value, (_key, item: unknown) => typeof item === 'number' ? Number(item.toPrecision(10)) : item)).digest('hex');
const v2 = (name: string): Promise<Uint8Array> => numericGuest(name, { [`${name}.ts`]: source(`${name}.v2`) });
/** The continuation minus the module's own bytes (a v0 module saves its memory, a v2 one its 16 slots) and its fuel
 *  (each ABI meters its own way). */
const withoutModules = (text: string): unknown => {
  const value = JSON.parse(text) as { host: { used: object } };
  return { ...value, contract: undefined, host: { ...value.host, modules: undefined, used: { ...value.host.used, fuel: undefined } } };
};

function doorWorld(): DeclaredScriptWorld {
  return new DeclaredScriptWorld({ fields: {}, archetypes: [], events: [201], maxEntities: 2 },
    [{ id: 1, name: 'door', position: [0, 0, 0], fields: {}, frozen: false, interactive: true }],
    { shared: [{ id: 101, name: 'open', type: 'bool', privacy: 'public', default: 0, min: 0, max: 1 }], player: [] }, new Map());
}
/** Ticks, a toggle event every fifth tick, a save at 40 and a restore at 90: the shared field and the script's call count. */
function driveLane(lane: ScriptLane): { open: number[]; snapshots: unknown[] } {
  const open: number[] = [], snapshots: unknown[] = [];
  let saved = '';
  for (let tick = 0; tick < 120; tick++) {
    if (tick % 5 === 0) lane.enqueue({ type: 201, target: 1, value: 0 });
    if (tick % 2 === 0) lane.step(tick); else lane.stepWithoutResults(tick);
    if (tick === 40) saved = lane.snapshot();
    if (tick === 90) lane.restore(saved);
    open.push(lane.world.checkpoint().shared[0] ?? Number.NaN); snapshots.push(withoutModules(lane.snapshot()));
  }
  return { open, snapshots };
}

test('the script lane runs a v2 module as it ran the v0 one, across a save and restore', async () => {
  const run = (bytes: Uint8Array): ReturnType<typeof driveLane> => driveLane(new ScriptLane({ world: doorWorld(), query: () => [], divisor: 1,
    modules: [{ name: 'door', bytes, seedLo: 0, seedHi: 0 }], bindings: [{ module: 'door', entity: 1, actorId: null, kind: 'server' }] }));
  const modern = run(await v2('door'));
  expect(recorded(modern)).toBe(V0_RECORDED.lane);
  expect(new Set(modern.open)).toEqual(new Set([0, 1]));
});

test('the composition runs v2 modules on its one host as it ran v0 ones', async () => {
  const door2 = await v2('door');
  /** Two roles on one host: a door each, the second at half rate. */
  const compose = (first: Uint8Array, second: Uint8Array) => {
    const drivers = [first, second].map((bytes, i) => new ScriptDriver({ divisor: 1 + i, query: () => [],
      world: new DeclaredScriptWorld({ fields: {}, archetypes: [], events: [201], maxEntities: 2 },
        [{ id: i + 1, name: `door${i}`, position: [0, 0, 0], fields: {}, frozen: false, interactive: true }],
        { shared: [{ id: 101, name: 'open', type: 'bool', privacy: 'public', default: 0, min: 0, max: 1 }], player: [] }, new Map()),
      modules: [{ name: `door${i}`, bytes, seedLo: 0, seedHi: 0 }], bindings: [{ module: `door${i}`, entity: i + 1, actorId: null, kind: 'server' }] }));
    return { drivers, composition: new ScriptComposition({ maxEntities: 4, modules: [first, second].map((bytes, i) => ({ name: `door${i}`, bytes, seedLo: 0, seedHi: 0 })),
      roles: drivers.map((driver, i) => driver.role(`role${i}`)), schedules: drivers.map((driver, i) => driver.schedule(`schedule${i}`, `role${i}`)) }) };
  };
  const drive = ({ drivers, composition }: ReturnType<typeof compose>): number[][] => {
    const shared: number[][] = [];
    let saved = '';
    for (let tick = 0; tick < 90; tick++) {
      if (tick % 3 === 0) for (const entity of [1, 2]) composition.enqueue({ type: 201, target: entity, value: 0 });
      composition.step(tick);
      if (tick === 30) saved = composition.snapshot();
      if (tick === 70) composition.restore(saved);
      shared.push(drivers.map(driver => driver.world.checkpoint().shared[0] ?? Number.NaN));
    }
    return shared;
  };
  // two v0 doors made V0_RECORDED.composition; two v2 doors make the same
  const mixed = drive(compose(door2, door2));
  expect(recorded(mixed)).toBe(V0_RECORDED.composition);
  expect(new Set(mixed.map(row => row.join()))).toEqual(new Set(['0,0', '1,0', '0,1', '1,1']));
});

test('an item hook answers the same actions on a v2 module', async () => {
  const answers = async (bytes: Uint8Array): Promise<(number | null)[]> => {
    const world = new ScriptWorld({ fields: {}, archetypes: [], events: [101, 102], maxEntities: 4 },
      [1001, 1002].map(id => ({ id, name: `item${id}`, position: [0, 0, 0] as [number, number, number], fields: {}, frozen: false, interactive: true })));
    Object.assign(world, { actor: (handle: number) => handle === 1001 || handle === 1002 ? 'owner' : undefined });
    const host = new ScriptHost({ world, query: () => [] });
    host.install('items', bytes);
    const hooks = [scriptItemHook(host, 'items', 1001, 101, 'owner'), scriptItemHook(host, 'items', 1002, 102, 'owner')];
    const out: (number | null)[] = [];
    for (let tick = 0; tick < 60; tick++) {
      host.beginTick(tick);
      out.push(hooks[tick % 2]?.({ tick, dt: 1 / 60, action: (tick % 5) as never, fuel: tick % 3, cooldown: 0 }) ?? null);
    }
    return out;
  };
  const modern = await answers(await v2('items'));
  expect(recorded(modern)).toBe(V0_RECORDED.items);
  expect(modern.filter(row => row !== null).length).toBeGreaterThan(5);
});

test('the client script lane draws the same frames from a v2 module, across a save and restore', async () => {
  const frames = (bytes: Uint8Array) => {
    const lane = new ClientScriptLane({ divisor: 2, modules: [{ name: 'idle', bytes, seedLo: 0, seedHi: 0 }],
      bindings: [0, 1, 2].map(style => ({ module: 'idle', entity: style + 1, name: `idle${style}`, readCount: 0, parameters: [style, 0.06, 1.6, 0],
        pose: true, maxOffset: 1, minScale: 0.5, maxScale: 2, emitters: [] })) });
    const observations = new Map([1, 2, 3].map(entity => [entity, { position: [entity * 3.5, 0, -2.25] as const, frozen: true, values: [] }]));
    const out: unknown[] = [];
    let saved = '';
    for (let tick = 0; tick < 120; tick++) {
      lane.step(tick, observations);
      if (tick === 30) saved = lane.snapshot();
      if (tick === 80) lane.restore(saved);
      out.push(lane.frames());
    }
    return out;
  };
  const modern = frames(await v2('idle'));
  expect(recorded(modern)).toBe(V0_RECORDED.client);
});

test('a species brain answers the same decisions on a v2 module', async () => {
  const decide = (bytes: Uint8Array) => {
    const lane = new SpeciesScriptLane({ id: 'test.brain', kind: 'script', module: createHash('sha256').update(bytes).digest('hex'), parameters: [],
      slots: [0], memory: [{ field: 'seen', initial: 0 }], maxSpeed: 5, maxTurnRate: 4, strikes: [{ event: 7, strike: 'bite' }] }, bytes);
    const out: unknown[] = [];
    for (let i = 0; i < 90; i++) {
      const px = Math.sin(i / 7) * 6, pz = Math.cos(i / 5) * 6, ax = 1, az = -1, distance = Math.hypot(px - ax, pz - az);
      const phase = i % 2 === 0 ? SPECIES_SCRIPT_PHASE.think : SPECIES_SCRIPT_PHASE.act;
      out.push(lane.decide(phase, [0, 1 / 60, phase, 1, 1, 0, i / 60, distance, 0, px, pz, ax, az, 0, 42, 0, i % 3 === 0 ? 1 : 0, i, distance]));
    }
    return out;
  };
  const modern = decide(await v2('brain'));
  expect(recorded(modern)).toBe(V0_RECORDED.brain);
  expect(modern.some(row => (row as { strike: string | null } | null)?.strike === 'bite')).toBe(true);
});

test('a mover kernel moves its mover the same on a v2 module', async () => {
  const travel = async (bytes: Uint8Array) => {
    const module = createHash('sha256').update(bytes).digest('hex');
    const data = parseMovers([{ id: 'test.lift', entity: 9001, module, kind: 'platform', at: { x: 0, y: 0, z: 0 }, euler: { x: 0, y: 0, z: 0 },
      enabled: true, boxes: [{ x: 0, y: 0, z: 0, hx: 1, hy: 0.1, hz: 1, rot: { x: 0, y: 0, z: 0, w: 1 } }], input: [0, 0, 0, 0, 6, 2, 1.5, 0, 0.5] }]);
    const host = await createMoverHost(data, new Map([[module, bytes]]), () => { throw new Error('No physics query'); });
    const out: unknown[] = [];
    for (let tick = 0; tick < 300; tick++) {
      host.beginTick(tick);
      const fields = host.world.entity(9001)?.fields ?? {}, action = tick === 5 || tick === 200 ? 1 : 0;
      const call = host.call(module, 9001, [tick, 1 / 60, action, 9001, 0, 9, fields[1] ?? 0, fields[2] ?? 0, fields[3] ?? 0, fields[4] ?? 0, fields[5] ?? 0, fields[6] ?? 0]);
      expect(call.ok).toBe(true);
      out.push(host.world.entity(9001));
    }
    return out;
  };
  const modern = await travel(await v2('ride'));
  expect(recorded(modern)).toBe(V0_RECORDED.mover);
  // it rose, dwelt at the top, came down and rose again
  const raising = new Set(modern.map(row => (row as { fields: Record<number, number> }).fields[6]));
  for (const state of [0, 1, 0.2, 0.5]) expect(raising.has(state)).toBe(true);
});

/** The elite-script call: every effect accepted and recorded, as the elite core consumed them. */
class EliteWorld extends ScriptWorld {
  readonly calls: ScriptEffect[][] = [];
  constructor() { super({ fields: {}, archetypes: [], events: [], maxEntities: 1 }, [{ id: 1, name: 'elite', position: [0, 0, 0], fields: {}, frozen: false, interactive: true }]); }
  override prepare(effects: readonly ScriptEffect[]): EffectTransaction { this.calls.push(effects.map(row => ({ ...row }))); return { spawns: 0, events: [], commit: () => {} }; }
}
/** Its exact Math query (kind 1): [op, kx, x, ky, y] answers f(kx * 8192 + x, ky * 8192 + y). */
function eliteMath(request: readonly number[]): number {
  const [op, kx = 0, x = 0, ky = 0, y = 0] = request, a = kx * 8192 + x, b = ky * 8192 + y;
  // rounded to 12 digits: the host's Math may differ in the last place between platforms (main red 47683923344)
  const value = op === 1 ? Math.sin(a) : op === 2 ? Math.cos(a) : op === 3 ? Math.atan2(a, b) : op === 4 ? Math.hypot(a, b) : Number.NaN;
  return Number(value.toPrecision(12));
}
const ELITE_PARAMETERS = [0.5, 3, 2, 1.5, 8, 0.6, 4, 2, 2, 3, 20, 0.2, 0.6, 1.5, 2, 12, 1, 0.9, 3, 2, 38, 0.95, 4, 2, 1, 0.3, 5, 3, 10, -10, 1.5];

test('an elite charge script runs its whole fight the same on a v2 module', async () => {
  const fight = (bytes: Uint8Array): ScriptEffect[][] => {
    const world = new EliteWorld();
    const host = new ScriptHost({ world, query: (kind, request) => kind === 410 ? ELITE_PARAMETERS : kind === 1 ? [eliteMath(request)] : [] });
    host.install('elite', bytes);
    // The loop the elite core closed: the script's mode verb (event 1) and its four slots come back as its next inputs.
    let mode = 0, slots = [0, 0, 0, 0], along = 0;
    for (let tick = 0; tick < 1500; tick++) {
      if (tick === 30) mode = 1;
      if (tick === 1200) mode = 5;
      along = mode === 3 ? along + 0.01 : 0;
      const px = Math.sin(tick / 90) * 6, pz = Math.cos(tick / 70) * 6;
      // after the fight it walks home (10, -10) and waits there
      const x = tick < 1200 ? Math.sin(tick / 130) * 3 : 10 + (1500 - tick) / 50, z = tick < 1200 ? -Math.cos(tick / 110) * 3 : -10;
      host.beginTick(tick);
      const call = host.call('elite', 1, [tick, 1 / 60, 0, 1, mode, 0, tick > 700 ? 1 : 0, Math.hypot(px - x, pz - z), 0, px, pz, x, z,
        0, 0, 0, 0, 0, 0, along, tick % 50 < 25 ? 1 : 3, ...slots]);
      expect(call.ok).toBe(true);
      for (const effect of call.effects) {
        if (effect.op === 3 && effect.a === 1) mode = effect.c;
        if (effect.op === 1 && effect.a >= 1 && effect.a <= 4) slots[effect.a - 1] = effect.b;
      }
      slots = [...slots];
    }
    return world.calls;
  };
  const modern = fight(await v2('elite-charge'));
  expect(recorded(modern)).toBe(V0_RECORDED.elite);
  // every mode ran: wait, circle, wheel, charge, open, home
  const modes = new Set(modern.flatMap(call => call.filter(row => row.op === 3 && row.a === 1).map(row => row.c)));
  expect([...modes].sort()).toEqual([0, 1, 2, 3, 4]);
});
