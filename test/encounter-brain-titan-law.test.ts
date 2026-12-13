// oxlint-disable-next-line import/no-nodejs-modules -- The product is shipped bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Euler, Vector3 } from 'three';
import * as v from 'valibot';
import { Rng } from '@wildshard/format/seededRng';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { Scope } from '../src/shared/engine/app/scope';
import { installPortableMath } from '../src/shared/engine/core/portableMath';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import type { SimHost } from '../src/server/engine/sim';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { OpenArenaFight, readArenaScriptData, type ArenaDraw, type ArenaSupportBody, type ArenaSupportRider, type OpenArenaFightSnapshot } from '../src/shared/game/boss/openArenaFight';
import { openArenaNativeViews } from '../src/server/game/boss/headlessArenaViews';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';
import { packTitan, titanLawBrain, titanLawState, unpackTitan } from './helpers/titanLawBrain';

// HOST-AUDIT HA18 (lane titan): the Storm Titan's law compare, its old side. One pilot drives `OpenArenaFight` on
// Nalati's built product (its two return modules lent, the real rows) over fake ports: the player, the mount, the
// riders' bodies, the weather, the wildlife and the tells, each logging what it is called with. A step's line is every
// port call, the fight's look word, the whirlwinds as drawn, the fire field's cells, the riders' bodies, the stream's
// state and what `BossScript` answers. The brain side (`titanLawBrain`, step 3 of the port) plays the same pilot and
// must log the same lines; until it exists, the old code holds itself: the same seed plays the same fight, a fight saved
// and restored mid-fight plays on as the unbroken one, and a deliberate break turns the compare red.
installPortableMath();
const DT = 1 / 60;
const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
if (descriptor === undefined) throw new Error('Missing output');
const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
const { hosts } = v.parse(v.object({ hosts: v.array(v.looseObject({ host: v.string() })) }), product.section('server/boss'));
const arenaRow = v.parse(v.looseObject({ fight: v.string(), geometry: v.string() }), hosts.find(entry => entry.host === 'boss.open-arena'));
const modules = product.section('actors/return-scripts') as Parameters<typeof ReturnProgram.lendModules>[2];
const DATA: ArenaScriptData = await readArenaScriptData(product, arenaRow);
const centre = DATA.arena.center, memory = DATA.support.actors?.memory ?? {};
const slotOf = (channel: string): string => { const slot = Object.entries(memory).find(([, name]) => name === channel)?.[0]; if (slot === undefined) throw new Error(`No rider slot for ${channel}`); return slot; };
const RIDER = { x: slotOf('x'), z: slotOf('z'), speed: slotOf('speed') };
const ground = (x: number, z: number): number => 0.02 * x + 0.01 * z + 1;

class Rider implements ArenaSupportBody {
  readonly position = new Vector3(); alive = true; maxHp = 0; hp = 0; readonly mem: Record<string, number> = {};
  share: ((scale: number, x: number, z: number) => number) | null = null;
  constructor(readonly id: string, x: number, z: number) { this.position.set(x, ground(x, z), z); }
  /** Toward its law's target at its law's speed: the patrol's steering, as plain as both sides can share. */
  step(dt: number): void {
    if (!this.alive) return;
    const tx = this.mem[RIDER.x] ?? this.position.x, tz = this.mem[RIDER.z] ?? this.position.z, speed = this.mem[RIDER.speed] ?? 0;
    const dx = tx - this.position.x, dz = tz - this.position.z, d = Math.hypot(dx, dz), go = Math.min(d, speed * dt);
    if (d > 1e-6) { this.position.x += dx / d * go; this.position.z += dz / d * go; this.position.y = ground(this.position.x, this.position.z); }
  }
  state(): string {
    const mem = Object.keys(this.mem).sort().map(key => `${key}=${this.mem[key]}`).join(',');
    return `${this.id} p${this.position.toArray().join(',')} a${this.alive} ${mem}`;
  }
}

/** One side: a fight over the fakes, its log, and the parts the pilot moves. */
interface Side {
  fight: OpenArenaFight<ArenaDraw>; readonly log: string[]; readonly stream: Rng; readonly player: Vector3;
  readonly riders: Rider[]; readonly mount: { on: boolean; off: number }; readonly boss: { state: string; engaged: boolean };
  readonly weather: { stormActive: boolean; flash: number };
  /** the fight saved as data and a fresh one restored from it, on the same fakes */
  readonly saveLoad: () => void;
  readonly words: () => string;
}

function side(seed: number, opts: { readonly breakContact?: boolean } = {}): Side {
  const log: string[] = [], stream = new Rng(seed), player = new Vector3(centre.x, 0, centre.z + 30), riders: Rider[] = [], bySite = new Map<number, Rider>();
  const mount = { on: true, off: 0 }, boss = { state: 'armed', engaged: false };
  const weather = { stormActive: true, flash: 0, raise: (event: string, fields: Readonly<Record<string, number>>): void => { log.push(`raise ${event} ${Object.entries(fields).map(([k, n]) => `${k}=${n}`).join(',')}`); } };
  let scope = new Scope('titan-law');
  const host = (): SimHost => ({ scope, groundHeightAt: ground }) as unknown as SimHost;
  let fakeHost = host();
  const build = (): OpenArenaFight<ArenaDraw> => {
    ReturnProgram.lendModules(scope, assets, modules);
    const fight = new OpenArenaFight<ArenaDraw>({
      scope, weather, tieSpot: null, ai: () => stream, fog: () => null, camera: { position: new Vector3(), rotation: new Euler() },
      wild: { trample: (...args: number[]) => { log.push(`trample ${args.join(',')}`); }, onEvent: (name, x, z) => { log.push(`wild ${name} ${x},${z}`); } },
      phone: true, ground, wind: { dirX: 0.94, dirZ: 0.33, speed: 6 },
    }, {
      player: { position: player }, get boss() { return boss; }, get engaged() { return boss.engaged; }, mounted: () => mount.on,
      contact: (name, origin, amount, why) => {
        log.push(`contact ${name} ${origin.toArray().join(',')} ${amount} ${why}`);
        return opts.breakContact === true ? name !== 'spear' : true;
      },
      throwRider: () => { log.push('throw'); mount.on = false; mount.off = 0; },
      horseSteed: amount => { log.push(`steed ${amount}`); }, feed: line => { log.push(`feed ${line}`); }, toast: line => { log.push(`toast ${line}`); },
      riderOwner: () => ({ spawnRider: at => {
        stream.next(); // a host spawn draws the shared stream: the brain's draws must fall around it as the law's did
        const body = new Rider(`r${riders.length}`, at.x, at.z); riders.push(body); log.push(`spawn ${body.id} ${at.x},${at.z}`);
        bySite.set(DATA.supportSites.findIndex(place => place.x === at.x && place.z === at.z), body);
        return rider(body);
      } }),
      heartScale: () => 1,
    }, DATA, openArenaNativeViews(fakeHost, DATA));
    // the frame slot: a server's sim read eases the pose; here both sides lend the same still slot
    fight.adoptView(scope, { frame: () => undefined, cells: fight.poseCells() });
    return fight;
  };
  const rider = (body: Rider): ArenaSupportRider => ({ body, share: law => { body.share = law; }, dissolve: () => { log.push(`dissolve ${body.id}`); } });
  const s: Side = {
    fight: build(), log, stream, player, riders, mount, boss, weather,
    saveLoad: () => {
      const saved = JSON.parse(JSON.stringify(s.fight.snapshot())) as OpenArenaFightSnapshot;
      s.words(); scope.dispose(); scope = new Scope('titan-law'); fakeHost = host();
      s.fight = build();
      s.fight.restore(saved, site => { const body = bySite.get(site); return body === undefined ? null : rider(body); });
    },
    words: () => shardRows(fakeHost).calls.splice(0).map(call => `${call.name}(${call.args.join(',')})`).join(' '),
  };
  return s;
}

/** The pilot: the same moves on either side, a line per step. */
function play(s: Side, opts: { readonly saveAt?: number; readonly seconds?: number }): string[] {
  const out: string[] = [];
  let t = 0, phase = 0, step = 0, won = false;
  const flush = (label: string): void => {
    const f = s.fight, loan = f.viewLoan, whirls = loan.whirls.drawn.map(d => `${d.k},${d.shown},${d.x},${d.z}`).join('/');
    const field = Array.from(loan.field.modeCells).join('');
    out.push(`${step} ${label} ${s.log.join(' ; ')} || ${s.words()} || look ${f.lookWord().join(',')} || whirls ${whirls} || field ${field} || ${s.riders.map(r => r.state()).join(' | ')} || rng${s.stream.snapshot().state} hp${f.hpFrac} sh${f.shielded} d${f.dead} in${f.inArena(s.player)} tied${f.tied} m${s.mount.on}`);
    s.log.length = 0; step++;
  };
  const tick = (fighting: boolean): void => {
    for (const r of s.riders) r.step(DT);
    if (!s.mount.on && (s.mount.off += DT) > 3) s.mount.on = true;
    s.fight.update(DT, t, fighting); t += DT;
  };
  const f = (): OpenArenaFight<ArenaDraw> => s.fight;
  f().tied = true; f().reset(0); flush('reset');
  s.boss.state = 'intro'; s.boss.engaged = true;
  f().seal(true); f().setInvulnerable(true);
  for (let it = 0; it < DATA.definition.intro; it += DT) { const focus = f().intro(it, false); tick(false); flush(`intro ${focus.toArray().join(',')}`); }
  s.boss.state = 'fight'; f().setInvulnerable(false); f().begin(0); flush('begin');
  const end = opts.seconds ?? 300;
  let after = -1;
  while (t < end && (after < 0 || t < after)) {
    if (won && after < 0) after = t + 8;
    // the pilot rides a circle round the centre, in and out of the spear's reach, and looses at the heart now and then
    // (a 20 s cycle: ride 14 s, then hold still 6 s, where the spear and the chains find the pilot)
    const r = 20 + 14 * Math.sin(t * 0.21), a = t * 0.35;
    if (t % 20 < 14) { s.player.set(centre.x + r * Math.cos(a), 0, centre.z + r * Math.sin(a)); s.player.y = ground(s.player.x, s.player.z); }
    const frame = Math.round(t / DT);
    if (!won && frame % 45 === 0) {
      const eye = s.player.clone().setY(s.player.y + 1.6), focus = f().body.focusWorld(new Vector3()), dir = focus.sub(eye).normalize();
      const hit = f().target(eye, dir, 400, null);
      s.log.push(`loose ${hit === null ? 'miss' : `hit ${hit.distance} ${hit.headshot}`}`);
      hit?.animal.applyDamage(25, hit.point, dir);
    }
    // the riders fall one by one in the second phase
    if (phase === 1 && frame % 240 === 120) { const r0 = s.riders.find(rd => rd.alive); if (r0 !== undefined) { r0.alive = false; s.log.push(`fell ${r0.id}`); } }
    tick(true);
    if (!won && phase < 2 && f().hpFrac <= (DATA.phases[phase + 1]?.at ?? 0)) { phase++; f().enterPhase(phase); }
    if (!won && f().dead) { won = true; s.boss.state = 'victory'; f().victory(); }
    if (opts.saveAt !== undefined && step === opts.saveAt) s.saveLoad();
    flush(`fight ${phase}`);
  }
  return out;
}

function compare(a: string[], b: string[]): void {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) expect({ step: i, line: b[i]?.slice(0, 4000) }).toEqual({ step: i, line: a[i]?.slice(0, 4000) });
}

test('HA18 titan: the pilot reaches every part of the old fight, and the same seed plays it again', () => {
  const a = play(side(11), {}), all = a.join('\n');
  const parts = ['fight 1', 'fight 2', 'spawn r0', 'fell r0', 'contact spear', 'contact chain', 'contact fire', 'throw', 'steed', 'raise', 'trample', 'open-arena.tell', 'HIS HEART IS OPEN', 'the dome breaks'];
  expect(parts.filter(part => !all.includes(part))).toEqual([]);
  compare(a, play(side(11), {}));
}, 120_000);

test('HA18 titan: a fight saved and restored mid-fight plays on as the unbroken one', () => {
  // two riders still riding (phase II), and the grass burning (phase III)
  const unbroken = play(side(11), {});
  compare(unbroken, play(side(11), { saveAt: 5500 }));
  compare(unbroken, play(side(11), { saveAt: 6700 }));
}, 120_000);

test('HA18 titan: a deliberate break turns the compare red', () => {
  const a = play(side(11), {}), b = play(side(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 120_000);

test('HA18 titan: the law\'s state packs into the brain\'s memory and back, mid-fight (phase II and III)', () => {
  const brain = titanLawBrain(DATA, arenaRow.geometry);
  for (const at of [5500, 6700]) {
    const s = side(11), held = s.saveLoad;
    let packed = 0;
    Object.assign(s, { saveLoad: () => {
      const law = titanLawState(JSON.parse(JSON.stringify(s.fight.snapshot())) as OpenArenaFightSnapshot), memory = packTitan(brain, law);
      expect(memory).toHaveLength(brain.memory.length);
      expect(memory.every(Number.isFinite)).toBe(true);
      expect(unpackTitan(brain, memory)).toEqual(law);
      packed++; held();
    } });
    play(s, { saveAt: at, seconds: at / 60 + 30 });
    expect(packed).toBe(1);
  }
}, 120_000);
