// oxlint-disable-next-line import/no-nodejs-modules -- The product is shipped bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Euler, Vector3 } from 'three';
import * as v from 'valibot';
import { Rng } from '@wildshard/format/seededRng';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { Scope } from '../src/shared/engine/app/scope';
import { installPortableMath } from '../src/shared/engine/core/portableMath';
import { sayFightView, shardRows } from '../src/shared/engine/sim/shardRows';
import { arenaBoundary, arenaTie } from '../src/shared/game/boss/arenaAnswers';
import type { SimHost } from '../src/server/engine/sim';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { ArenaWhirls, type ArenaWhirlsSnapshot } from '../src/shared/game/boss/arenaWhirls';
import { OpenArenaFight, readArenaScriptData, type ArenaDraw, type ArenaSupportBody, type ArenaSupportRider, type OpenArenaFightSnapshot } from '../src/shared/game/boss/openArenaFight';
import { openArenaNativeViews } from '../src/server/game/boss/headlessArenaViews';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';
import { titanBrainModule } from './helpers/titanBrainModule';
import { packTitan, titanLawBrain, titanLawReference, titanLawState, titanTieView, unpackTitan, TITAN_TELLS } from './helpers/titanLawBrain';
import { brainFight, type BrainFight, type EncounterPorts } from '../src/server/engine/ai/encounterBrain';
import type { BossScript, BossState } from '../src/shared/engine/ai/BossBrain';
import { CellField, type CellFieldSnapshot } from '../src/shared/game/systems/cellField';
import { ARENA_TELL_CALLS } from '../src/shared/game/shardfile/wirePrompts';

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
  // the rest of an encounter body, read by neither side
  yaw = 0; hidden = false; readonly attackPhase = -1; readonly scale = 1; readonly lookTarget = new Vector3(); lookWeight = 0;
  constructor(readonly id: string, x: number, z: number) { this.position.set(x, ground(x, z), z); }
  startAttack(): void { /* a rider's attacks are its law's */ }
  cancelAttack(): void { /* none */ }
  setMotion(): void { /* steered by its marks */ }
  place(): void { /* never placed */ }
  headWorld(out: Vector3): Vector3 { return out.copy(this.position); }
  applyDamage(): boolean { return false; }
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

/** One side: a fight over the fakes, its log, and the parts the pilot moves and reads. */
interface Side {
  readonly script: BossScript; readonly log: string[]; readonly stream: Rng; readonly player: Vector3;
  readonly riders: Rider[]; readonly mount: { on: boolean; off: number }; readonly boss: { state: BossState };
  readonly weather: { stormActive: boolean };
  /** the tie prompt pressed (`standing` the reward stands untaken), through the fight's tie decision */
  readonly tie: (standing: boolean) => void; readonly tied: () => boolean;
  /** the heart's world point, where the pilot aims */
  readonly focus: () => Vector3;
  /** an arrow from `eye` along `dir` (25 damage when it finds the heart): what the pilot logs */
  readonly loose: (eye: Vector3, dir: Vector3) => string;
  readonly look: () => number[]; readonly whirls: () => string; readonly field: () => string;
  /** after the fight's update at `t` (the brain host poses its cloud there, as the fight's update ended) */
  readonly after: (t: number) => void;
  /** the fight saved as data and a fresh one restored from it, on the same fakes */
  readonly saveLoad: () => void;
  readonly words: () => string;
  /** the old fight's continuation (the old side only) */
  readonly snapshot?: () => OpenArenaFightSnapshot;
}
const WIND = { dirX: 0.94, dirZ: 0.33, speed: 6 };
const engagedIn = (state: BossState): boolean => state === 'intro' || state === 'fight' || state === 'beat';
const BRAIN = titanLawBrain(DATA, arenaRow.geometry);
/** HA18 (lane titan-9): the law as Nalati writes it, the AssemblyScript module (`titanBrainModule`), in the reference's place. */
const AS_LAW = await titanBrainModule(DATA, BRAIN);
// one loan a scope: the product's modules and the law's together
const AS_ASSETS = new Map([...assets, ...AS_LAW.assets]), AS_MODULES = [
  // a loan holds eight modules: the two the fight's programs run (attack, wind), then the law's
  ...(modules as readonly { readonly module: string }[]).filter(row => [DATA.programs.attack, DATA.programs.wind].some(p => (p?.script as { module?: string }).module === row.module)),
  AS_LAW.moduleRow] as unknown as typeof modules;
/** The lines the host's own pieces toast (the field's and the movers' contacts). */
const HOST_LINES: Readonly<Record<string, string>> = { fire: DATA.lines.burning, whirl: DATA.lines.whirl };

/** The fakes both sides share: the log, the stream, the player, the riders, the mount, the boss brain, the weather. */
function fakes(seed: number, breakContact: boolean) {
  const log: string[] = [], stream = new Rng(seed), player = new Vector3(centre.x, 0, centre.z + 30), riders: Rider[] = [], bySite = new Map<number, Rider>();
  const mount = { on: true, off: 0 }, boss = { state: 'dormant' as BossState };
  // the encounter's arming (the tie press and the boundary's answer arm and disarm it)
  const arming = { arm: (): void => { log.push('arm'); boss.state = 'armed'; }, disarm: (): void => { log.push('disarm'); boss.state = 'dormant'; } };
  // the boundary's own ports: the prompt (logged as its label lands, after its reach), the hold, the wall, the clear
  const prompt = { radius: 0, said: DATA.lines.tie, get label(): string { return this.said; }, set label(text: string) { this.said = text; log.push(`prompt ${this.radius} ${text}`); } };
  const hold = (dx: number, dz: number): void => { if (dx === 0 && dz === 0) return; player.x += dx; player.z += dz; log.push(`hold ${player.x},${player.z}`); };
  const record = { kill: (kind: string, variant: string): void => { log.push(`kill ${kind} ${variant}`); }, feat: (kind: string): void => { log.push(`feat ${kind}`); } };
  const weather = { stormActive: true, flash: 0, raise: (event: string, fields: Readonly<Record<string, number>>): void => { log.push(`raise ${event} ${Object.entries(fields).map(([k, n]) => `${k}=${n}`).join(',')}`); } };
  const contact = (name: string, origin: Vector3, amount: number, why: string): boolean => {
    log.push(`contact ${name} ${origin.toArray().join(',')} ${amount} ${why}`);
    return breakContact ? name !== 'spear' : true;
  };
  const spawn = (site: number, x: number, z: number): Rider => {
    stream.next(); // a host spawn draws the shared stream: the brain's draws must fall around it as the law's did
    const body = new Rider(`r${riders.length}`, x, z); riders.push(body); log.push(`spawn ${body.id} ${x},${z}`); bySite.set(site, body);
    return body;
  };
  const wild = { trample: (...args: number[]): void => { log.push(`trample ${args.join(',')}`); }, onEvent: (name: string, x: number, z: number): void => { log.push(`wild ${name} ${x},${z}`); } };
  const words = (host: SimHost): string => shardRows(host).calls.splice(0).map(call => `${call.name}(${call.args.join(',')})`).join(' ');
  return { log, stream, player, riders, bySite, mount, boss, weather, contact, spawn, wild, words, arming, prompt, hold, record };
}

function oldSide(seed: number, opts: { readonly breakContact?: boolean } = {}): Side {
  const k = fakes(seed, opts.breakContact === true), { log, stream, player, riders, bySite, mount, boss, weather } = k;
  let scope = new Scope('titan-law');
  const host = (): SimHost => ({ scope, groundHeightAt: ground }) as unknown as SimHost;
  let fakeHost = host();
  const rider = (body: Rider): ArenaSupportRider => ({ body, share: law => { body.share = law; }, dissolve: () => { log.push(`dissolve ${body.id}`); } });
  const build = (): OpenArenaFight<ArenaDraw> => {
    ReturnProgram.lendModules(scope, assets, modules);
    const built = new OpenArenaFight<ArenaDraw>({
      scope, weather, tieSpot: null, ai: () => stream, fog: () => null, camera: { position: new Vector3(), rotation: new Euler() },
      wild: k.wild, phone: true, ground, wind: WIND,
    }, {
      player: { position: player }, get boss() { return boss; }, get engaged() { return engagedIn(boss.state); }, mounted: () => mount.on,
      contact: k.contact,
      throwRider: () => { log.push('throw'); mount.on = false; mount.off = 0; },
      horseSteed: amount => { log.push(`steed ${amount}`); }, feed: line => { log.push(`feed ${line}`); }, toast: line => { log.push(`toast ${line}`); },
      riderOwner: () => ({ spawnRider: at => rider(k.spawn(DATA.supportSites.findIndex(place => place.x === at.x && place.z === at.z), at.x, at.z)) }),
      heartScale: () => 1,
    }, DATA, openArenaNativeViews(fakeHost, DATA));
    // the frame slot: a server's sim read eases the pose; here both sides lend the same still slot
    built.adoptView(scope, { frame: () => undefined, cells: built.poseCells() });
    return built;
  };
  let fight = build();
  const s: Side = {
    script: new Proxy({} as BossScript, { get: (_t, key) => {
      const value: unknown = Reflect.get(fight, key);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(fight) : value;
    } }),
    log, stream, player, riders, mount, boss, weather,
    tie: standing => {
      const word = titanTieView(DATA);
      arenaTie(fight.life, { engaged: engagedIn(boss.state), victory: boss.state === 'victory', hit: standing, mounted: mount.on, storm: weather.stormActive }, DATA.tieLines,
        { boss: k.arming, fight, toast: line => { log.push(`toast ${line}`); sayFightView(fakeHost, word, [DATA.tieLines.indexOf(line)]); } });
    },
    tied: () => fight.tied,
    focus: () => fight.body.focusWorld(new Vector3()),
    loose: (eye, dir) => {
      const hit = fight.target(eye, dir, 400, null);
      const line = `loose ${hit === null ? 'miss' : `hit ${hit.distance} ${hit.headshot}`}`;
      hit?.animal.applyDamage(25, hit.point, dir);
      return line;
    },
    look: () => fight.lookWord(),
    whirls: () => fight.viewLoan.whirls.drawn.map(d => `${d.k},${d.shown},${d.x},${d.z}`).join('/'),
    field: () => Array.from(fight.viewLoan.field.modeCells).join(''),
    // the boundary's answer, applied after the update as the fight's host does
    after: () => {
      const answer = fight.takeBoundary();
      if (answer !== null) arenaBoundary(answer, DATA.lines, DATA.record, { boss: k.arming, fight, toast: () => undefined, prompt: k.prompt, player,
        motor: { move: (_p, d) => { k.hold(d.x, d.z); return { grounded: true } as never; } },
        wall: () => { k.contact('wall', player.clone(), DATA.view.wallDamage, DATA.lines.wall); }, clear: () => { log.push('sky'); }, persistence: k.record });
    },
    saveLoad: () => {
      const saved = JSON.parse(JSON.stringify(fight.snapshot())) as OpenArenaFightSnapshot;
      s.words(); scope.dispose(); scope = new Scope('titan-law'); fakeHost = host();
      fight = build();
      fight.restore(saved, site => { const body = bySite.get(site); return body === undefined ? null : rider(body); });
    },
    words: () => k.words(fakeHost),
    snapshot: () => fight.snapshot(),
  };
  return s;
}

type CloudBodyPort = ReturnType<ReturnType<typeof openArenaNativeViews>['body']>;

function brainSide(seed: number, opts: { readonly breakContact?: boolean; readonly as?: boolean; readonly breakGround?: boolean } = {}): Side {
  const k = fakes(seed, opts.breakContact === true), { log, stream, player, riders, mount, boss, weather } = k, clock = { now: 0 };
  let scope = new Scope('titan-brain');
  const host = (): SimHost => ({ scope, groundHeightAt: ground }) as unknown as SimHost;
  let fakeHost = host();
  const holder: { fight?: BrainFight<Rider> } = {};
  const live = (): BrainFight<Rider> => { if (holder.fight === undefined) throw new Error('no brain fight'); return holder.fight; };
  const column = (field: string): number => live().lane.column(field)?.get() ?? Number.NaN;
  const poseKeys = Object.keys(DATA.pose), step = DATA.script.fight.retainEvents.step;
  const build = (saved?: { field: CellFieldSnapshot; movers: ArenaWhirlsSnapshot }): { field: CellField; movers: ArenaWhirls; body: CloudBodyPort; pose: Record<string, number> } => {
    if (opts.as === true) ReturnProgram.lendModules(scope, AS_ASSETS, AS_MODULES); else ReturnProgram.lendModules(scope, assets, modules);
    const author = ReturnProgram.page(DATA.programs.attack, scope), wind = ReturnProgram.page(DATA.programs.wind, scope);
    const views = openArenaNativeViews(fakeHost, DATA), arena = views.arena(), pose: Record<string, number> = { ...DATA.pose }, body = views.body(pose);
    const field = new CellField(DATA.field, wind, stream);
    const scorch = (cell: number): void => { k.wild.trample(field.x(cell), field.z(cell), DATA.tuning.cell * 0.6, 1, 0, 0); };
    const seat = { mounted: () => mount.on, dismount: () => { log.push('throw'); mount.on = false; mount.off = 0; }, steed: (amount: number) => { log.push(`steed ${amount}`); } };
    // the movers piece's host half: the whirlwinds' wander laws, their gate the brain's
    const movers = new ArenaWhirls(DATA.whirls, wind, author, scope, ground);
    if (saved !== undefined) { field.restore(saved.field); movers.restore(saved.movers); }
    const tell = (kind: string) => (index: number, call: number, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0): void => {
      const told = arena.tell(kind, index), name = ARENA_TELL_CALLS[call];
      if (name === 'ring') told.ring(a, b, c, d); else if (name === 'lane') told.lane(a, b, c, d, e, f); else if (name === 'wedge') told.wedge(a, b, c, d, e, f); else told.hide();
    };
    const ports: EncounterPorts<Rider> = {
      arena: { floorAt: () => undefined, pile: () => undefined, clear: () => undefined, drain: () => undefined,
        inArena: () => column(`life.${step.enter}`) === 1, seal: () => undefined },
      body: { spawn: () => null, retire: a => { a.alive = false; log.push(`dissolve ${a.id}`); }, bind: () => undefined, ready: () => undefined },
      spawnAdd: (i, x, z) => k.spawn(i, x, z), player: { position: player, dash: () => undefined },
      hurt: () => undefined, cut: () => false, hazard: () => undefined, rng: () => stream.next(),
      feed: line => { log.push(`feed ${line}`); }, toast: line => { log.push(`toast ${line}`); },
      views: { ...Object.fromEntries(TITAN_TELLS.map(kind => [kind, tell(kind)])), [titanTieView(DATA)]: (...args: number[]) => { sayFightView(fakeHost, titanTieView(DATA), args); } },
      rewardPoint: () => new Vector3(), respawnPoint: () => ({ pos: new Vector3(), yaw: 0 }),
      mount: seat,
      weather: { storm: () => weather.stormActive, flash: () => weather.flash, sky: () => { log.push('sky'); },
        bolt: (x, z) => { weather.raise(DATA.weather.strike, { x, y: ground(x, z), z, kind: 0 }); weather.flash = 1; k.wild.onEvent('lightning', x, z); } },
      posed: { show: on => { body.setVisible(on); }, pose: (channel, value) => { pose[channel] = value; }, focus: out => body.focusWorld(out) },
      field: { ignite: (x, z) => { field.activate(x, z); }, spread: dt => { for (const cell of field.update(dt, { wx: WIND.dirX, wz: WIND.dirZ })) scorch(cell); },
        sense: dt => {
          const contact = field.sense(dt, player, { mounted: Number(mount.on) });
          if ((contact['hurt'] ?? 0) > 0) k.contact('fire', player, contact['hurt'] ?? 0, HOST_LINES['fire'] ?? '');
          if ((contact['speed'] ?? 0) < 0) seat.steed(contact['speed'] ?? 0);
        },
        out: () => { for (const cell of field.deactivate()) scorch(cell); }, clear: () => { field.clear(); } },
      movers: { show: (i, shown, ease) => { movers.show(i, shown, ease); }, step: (dt, think) => {
        for (const at of movers.wander(clock.now, dt > 0, think, { wx: WIND.dirX, wz: WIND.dirZ, px: player.x, pz: player.z }))
          if (k.contact('whirl', new Vector3(at.x, at.y, at.z), DATA.tuning.whirlDamage, HOST_LINES['whirl'] ?? '')) seat.dismount();
      } },
      prompt: (radius, label) => { k.prompt.radius = radius; k.prompt.label = label; },
      hold: (x, z) => { k.hold(x - player.x, z - player.z); },
      record: () => { k.record.kill(DATA.record.kind, DATA.record.variant); k.record.feat(DATA.record.kind); },
      arm: (on, first) => { if (on) { if (first) k.arming.disarm(); k.arming.arm(); } else k.arming.disarm(); },
      state: () => boss.state, contact: k.contact,
    };
    // the law's ground queries are its host's to answer; `breakGround` answers them half a metre off
    const lawHost = opts.breakGround === true ? ({ scope, groundHeightAt: (x: number, z: number) => ground(x, z) + 0.5 }) as unknown as SimHost : fakeHost;
    const law = opts.as === true ? ReturnProgram.native(lawHost, AS_LAW.row) : titanLawReference(DATA, BRAIN, { author, ground });
    holder.fight = brainFight({ brain: BRAIN, hazards: [], ground: 0 }, law, stream, ports);
    return { field, movers, body, pose };
  };
  let parts = build();
  const s: Side = {
    // the movers' wander laws read the update's clock (the host's own), as the fight's whirlwinds did
    script: new Proxy({} as BossScript, { get: (_t, key) => key === 'update'
      ? (dt: number, t: number, fighting: boolean): void => { clock.now = t; live().script.update(dt, t, fighting); }
      : Reflect.get(live().script, key) }),
    log, stream, player, riders, mount, boss, weather,
    tie: standing => { live().tie(mount.on ? 1 : 0, standing); }, tied: () => column('life.tied') === 1,
    focus: () => parts.body.focusWorld(new Vector3()),
    loose: (eye, dir) => {
      const hit = live().heart.target(eye, dir, 400);
      const line = `loose ${hit === null ? 'miss' : `hit ${hit.distance} ${hit.open}`}`;
      if (hit !== null) live().heart.strike(25, hit.point);
      return line;
    },
    look: () => [...['look.visible', 'look.alpha', 'look.flash', 'look.dome', 'life.sealed', 'life.fighting', 'life.open', 'life.victoryT', 'life.hp', 'life.tied', `life.${step.mask}`].map(column),
      // the aim's operands are the view slot's cells, still on both sides
      0, 0, column('spear.x'), column('spear.y'), column('spear.z'), ...poseKeys.map(key => column(`pose.${key}`))],
    whirls: () => parts.movers.drawn.map(d => `${d.k},${d.shown},${d.x},${d.z}`).join('/'),
    field: () => Array.from(parts.field.modeCells).join(''),
    after: t => {
      // the cloud posed from the brain's memory as the update ended (shown, or fading after the win), as the fight's was
      if (column('look.visible') !== 1 && column('life.victoryT') < 0) return;
      for (const key of poseKeys) parts.pose[key] = column(`pose.${key}`);
      parts.body.update(t, { position: new Vector3(), rotation: new Euler() });
    },
    saveLoad: () => {
      const saved: unknown = JSON.parse(JSON.stringify(live().continuation(body => body.id)));
      const held = JSON.parse(JSON.stringify({ field: parts.field.snapshot(), movers: parts.movers.snapshot() })) as { field: CellFieldSnapshot; movers: ArenaWhirlsSnapshot };
      s.words(); scope.dispose(); scope = new Scope('titan-brain'); fakeHost = host();
      parts = build(held);
      live().restore(saved, id => riders.find(r => r.id === id) ?? null);
      parts.body.setVisible(column('look.visible') === 1);
    },
    words: () => k.words(fakeHost),
  };
  return s;
}

/** The pilot: the same moves on either side, a line per step. */
function play(s: Side, opts: { readonly saveAt?: number; readonly seconds?: number; readonly wipe?: boolean }): string[] {
  const out: string[] = [], sc = s.script;
  let t = 0, phase = 0, step = 0, won = false, secondFrom = -1, wiped = false;
  const flush = (label: string): void => {
    out.push(`${step} ${label} ${s.log.join(' ; ')} || ${s.words()} || look ${s.look().join(',')} || whirls ${s.whirls()} || field ${s.field()} || ${s.riders.map(r => r.state()).join(' | ')} || rng${s.stream.snapshot().state} hp${sc.hpFrac} sh${sc.shielded} d${sc.dead} in${sc.inArena(s.player)} tied${s.tied()} m${s.mount.on}`);
    s.log.length = 0; step++;
  };
  const tick = (fighting: boolean): void => {
    for (const r of s.riders) r.step(DT);
    if (!s.mount.on && (s.mount.off += DT) > 3) s.mount.on = true;
    sc.update(DT, t, fighting); s.after(t); t += DT;
  };
  s.tie(false); flush('tie'); sc.reset(0); flush('reset');
  s.boss.state = 'intro';
  sc.seal(true); sc.setInvulnerable(true);
  for (let it = 0; it < DATA.definition.intro; it += DT) { const focus = sc.intro(it, false); tick(false); flush(`intro ${focus.toArray().join(',')}`); }
  s.boss.state = 'fight'; sc.setInvulnerable(false); sc.begin(0); flush('begin');
  const end = opts.seconds ?? 300;
  let after = -1;
  while (t < end && (after < 0 || t < after)) {
    if (won && after < 0) after = t + 8;
    // the pilot rides a circle round the centre, in and out of the spear's reach, and looses at the heart now and then
    // (a 20 s cycle: ride 14 s, then hold still 6 s, where the spear and the chains find the pilot)
    const r = 20 + 14 * Math.sin(t * 0.21), a = t * 0.35;
    if (t % 20 < 14) { s.player.set(centre.x + r * Math.cos(a), 0, centre.z + r * Math.sin(a)); s.player.y = ground(s.player.x, s.player.z); }
    // the wipe pilot (opts.wipe): in phase II it lets the riders ride and, holding, rides into the first whirlwind shown; 40 s
    // in, the encounter wipes and phase II starts again (the riders still riding dissolve)
    const second = opts.wipe === true && phase === 1 && !wiped;
    if (second && secondFrom < 0) secondFrom = t;
    if (second && t % 20 >= 14) {
      const shown = s.whirls().split('/').map(row => row.split(',').map(Number)).find(row => row[1] === 1);
      if (shown !== undefined) s.player.set(shown[2] ?? 0, ground(shown[2] ?? 0, shown[3] ?? 0), shown[3] ?? 0);
    }
    if (second && t - secondFrom > 40) { wiped = true; sc.reset(1); sc.begin(1); s.log.push('wiped'); }
    const frame = Math.round(t / DT);
    if (!won && frame % 45 === 0) {
      const eye = s.player.clone().setY(s.player.y + 1.6), dir = s.focus().sub(eye).normalize();
      s.log.push(s.loose(eye, dir));
    }
    // the riders fall one by one in the second phase
    if (phase === 1 && !second && frame % 240 === 120) { const r0 = s.riders.find(rd => rd.alive); if (r0 !== undefined) { r0.alive = false; s.log.push(`fell ${r0.id}`); } }
    tick(true);
    if (!won && phase < 2 && sc.hpFrac <= (DATA.phases[phase + 1]?.at ?? 0)) { phase++; sc.enterPhase(phase); }
    if (!won && sc.dead) { won = true; s.boss.state = 'victory'; sc.victory(); }
    if (opts.saveAt !== undefined && step === opts.saveAt) s.saveLoad();
    flush(`fight ${phase}`);
  }
  return out;
}

const side = oldSide;

/**
 * The threshold pilot (titan-5): the tie prompt and the boundary on their own. On foot, then in a calm, the press
 * only speaks; mounted in the storm it arms; riding out of the ring disarms; tied again, it rides out mid-fight and the
 * wall holds it; after the win the press finds the reward standing. `saveAt` saves and restores at that step.
 */
function threshold(s: Side, opts: { readonly saveAt?: number } = {}): string[] {
  const out: string[] = [], sc = s.script;
  let t = 0, step = 0;
  const flush = (label: string): void => {
    out.push(`${step} ${label} ${s.log.join(' ; ')} || ${s.words()} || look ${s.look().join(',')} || ${s.riders.map(r => r.state()).join(' | ')} || rng${s.stream.snapshot().state} hp${sc.hpFrac} tied${s.tied()} m${s.mount.on} b${s.boss.state} p${s.player.x},${s.player.z}`);
    s.log.length = 0; step++;
  };
  const at = (r: number): void => { s.player.set(centre.x, 0, centre.z + r); s.player.y = ground(s.player.x, s.player.z); };
  const wait = (seconds: number, fighting: boolean, label: string): void => {
    for (let end = t + seconds; t < end; t += DT) {
      for (const r of s.riders) r.step(DT);
      sc.update(DT, t, fighting); s.after(t);
      if (opts.saveAt !== undefined && step === opts.saveAt) s.saveLoad();
      flush(label);
    }
  };
  const press = (standing: boolean, label: string): void => { s.tie(standing); flush(label); };
  at(30); s.mount.on = false; wait(0.5, false, 'foot'); press(false, 'press foot');
  s.mount.on = true; s.weather.stormActive = false; wait(0.5, false, 'calm'); press(false, 'press calm');
  s.weather.stormActive = true; wait(0.5, false, 'storm'); press(false, 'press storm');
  at(110); wait(1, false, 'out'); at(30); wait(0.5, false, 'back'); press(false, 'press again');
  s.weather.stormActive = false; wait(0.5, false, 'calm again'); s.weather.stormActive = true; press(false, 'press third');
  sc.reset(0); flush('reset'); s.boss.state = 'intro'; sc.seal(true);
  for (let it = 0; it < 1; it += DT) { sc.intro(it, true); wait(DT, false, 'intro'); }
  s.boss.state = 'fight'; sc.begin(0); flush('begin');
  wait(1, true, 'fight'); s.mount.on = false; at(90); wait(1.5, true, 'wall'); at(30); wait(1, true, 'in'); s.mount.on = true;
  sc.clampHp(0); s.boss.state = 'victory'; sc.victory(); flush('victory');
  wait(2, false, 'won'); press(true, 'press won'); at(90); wait(1, false, 'leave');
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
      const law = titanLawState(JSON.parse(JSON.stringify(s.snapshot?.())) as OpenArenaFightSnapshot), memory = packTitan(brain, law);
      expect(memory).toHaveLength(brain.memory.length);
      expect(memory.every(Number.isFinite)).toBe(true);
      expect(unpackTitan(brain, memory)).toEqual(law);
      packed++; held();
    } });
    play(s, { saveAt: at, seconds: at / 60 + 30 });
    expect(packed).toBe(1);
  }
}, 120_000);

test('HA18 titan: the brain side plays the old fight line for line, saved and restored in phase II and III alike', () => {
  const unbroken = play(side(11), {}), brain = play(brainSide(11), {}), all = brain.join('\n');
  expect(brain.length).toBeGreaterThan(7000);
  expect(['fight 2', 'spawn r2', 'contact spear', 'contact chain', 'contact fire', 'throw', 'open-arena.tell'].filter(part => !all.includes(part))).toEqual([]);
  compare(unbroken, brain);
  compare(unbroken, play(brainSide(11), { saveAt: 5500 }));
  compare(unbroken, play(brainSide(11), { saveAt: 6700 }));
}, 300_000);

test('HA18 titan: the wipe pilot (the riders ride and dissolve, the whirlwinds and the lanes strike) plays alike on both sides', () => {
  const law = play(side(11), { wipe: true, seconds: 200 }), all = law.join('\n');
  expect(['wiped', 'dissolve', 'contact wind', 'contact whirl'].filter(part => !all.includes(part))).toEqual([]);
  compare(law, play(brainSide(11), { wipe: true, seconds: 200 }));
}, 300_000);

test('HA18 titan: a deliberate break on the brain side turns the compare red', () => {
  const a = play(side(11), {}), b = play(brainSide(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 300_000);

test('HA18 titan: the threshold (the tie press and the boundary\'s answer) plays alike on both sides, saved and restored', () => {
  const law = threshold(side(11)), all = law.join('\n');
  // every tie line, every prompt label, both disarms, the wall's hold and hurt, the clear's sky and records
  const parts = [...DATA.tieLines.map(line => `toast ${line}`), ...[DATA.lines.tie, DATA.lines.tieOnFoot, DATA.lines.tieQuiet].map(label => `${label} ;`),
    'arm ;', 'disarm', 'hold', 'contact wall', 'sky', 'kill', 'feat', `${titanTieView(DATA)}(2)`];
  expect(parts.filter(part => !all.includes(part))).toEqual([]);
  compare(law, threshold(side(11), { saveAt: 200 }));
  compare(law, threshold(brainSide(11)));
  // tied and armed; then mid-fight, on foot at the wall
  compare(law, threshold(brainSide(11), { saveAt: 200 }));
  compare(law, threshold(brainSide(11), { saveAt: 340 }));
}, 120_000);

test('HA18 titan: a deliberate break of the threshold on the brain side turns it red', () => {
  const law = threshold(side(11)), broken = brainSide(11), tie = broken.tie;
  Object.assign(broken, { tie: (standing: boolean) => { tie(!standing); } });
  const b = threshold(broken);
  expect(law.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 120_000);

// HA18 (lane titan-9): the AS program against the TS reference, as the reference was held against the old fight: line
// for line, saved in phase II and III, the wipe and the threshold pilots, and deliberate breaks turning red.
const asSide = (seed: number, opts: { readonly breakContact?: boolean; readonly breakGround?: boolean } = {}): Side => brainSide(seed, { ...opts, as: true });

test('HA18 titan: the AS program plays the old fight line for line, saved and restored in phase II and III alike', () => {
  const unbroken = play(side(11), {}), brain = play(asSide(11), {});
  expect(brain.length).toBeGreaterThan(7000);
  compare(unbroken, brain);
  compare(unbroken, play(asSide(11), { saveAt: 5500 }));
  compare(unbroken, play(asSide(11), { saveAt: 6700 }));
}, 600_000);

test('HA18 titan: the AS program plays the wipe pilot alike', () => {
  compare(play(side(11), { wipe: true, seconds: 200 }), play(asSide(11), { wipe: true, seconds: 200 }));
}, 600_000);

test('HA18 titan: the AS program plays the threshold alike, saved and restored', () => {
  const law = threshold(side(11));
  compare(law, threshold(asSide(11)));
  compare(law, threshold(asSide(11), { saveAt: 200 }));
  compare(law, threshold(asSide(11), { saveAt: 340 }));
}, 600_000);

test('HA18 titan: deliberate breaks on the AS side turn the compares red', () => {
  const a = play(side(11), {}), b = play(asSide(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
  // the ground the law asks under the spear's point and a charging rider is the host's answer, not a guess
  const g = play(asSide(11, { breakGround: true }), {});
  expect(a.findIndex((line, i) => line !== g[i])).toBeGreaterThan(0);
  const law = threshold(side(11)), broken = asSide(11), tie = broken.tie;
  Object.assign(broken, { tie: (standing: boolean) => { tie(!standing); } });
  const t = threshold(broken);
  expect(law.findIndex((line, i) => line !== t[i])).toBeGreaterThan(0);
}, 600_000);
