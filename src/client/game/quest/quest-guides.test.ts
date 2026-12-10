import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { Scope } from '@wildshard/engine/app/scope';
import { Flags } from '@wildshard/engine/world/interact/flags';
import type { ShardContext } from '../shard/context';
import { publishBoundQuest } from '../../../shared/game/quest/boundState';
import { publishBoundChapter } from '../../../shared/game/quest/chapterBindings';
import { chapterLeadPosition } from '../../../shared/game/quest/chapterLeads';
import { GUIDE_EVENT, guideStep, type GuideWalkState } from '../../../shared/game/quest/guideWalk';
import { commitQuestEffects } from '../../../shared/game/quest/effects';
import { installChapterLead } from './chapterDirector';
import { installQuestGuides, questGuideRows } from './questGuides';
import { pageMoments } from '../shardfile/pageMoments';

// HOST-AUDIT HA19 (Wave 2): a quest's guide row (`quests/quests` `guides`) plays on the page as the quest view host's chapter
// lead played: the same walk, the same body moves every frame, the same appear and done effects, the same moments where
// its puffs burst. The old lead decided through its chapter's projection; here that projection is the walk itself, so this
// holds the frame code and the effects equal (the shard's own projection is held equal to the walk in its repo).
const PATH: [number, number][] = [[0, 0], [5, 30], [-4, 62], [3, 95]];
const WALK = { first: 70, near: 16, past: 4, trot: 1.3, gone: 1.1 };
const MOTION = { faceTurn: 3, trotSpeed: 4.5, trotTurn: 4, stopTurn: 1 };
const APPEAR = 'Something pale stands on the road', DONE = 'It is gone';

interface Body {
  position: Vector3; yaw: number; want: number; speed: number; turn: number; alive: boolean; hidden: boolean; herd: number; lookWeight: number;
  readonly lookTarget: Vector3; readonly mesh: { visible: boolean; removeFromParent: () => void };
  place: (x: number, z: number, yaw: number) => void; setDrawLod: (lod: number) => void; sampleTerrain: () => void;
  update: (dt: number, t: number, drawn: boolean) => void; setMotion: (yaw: number, speed: number, turn: number) => void;
}
function body(kind: string, x: number, z: number, yaw: number, log: string[]): Body {
  const self: Body = { position: new Vector3(x, 0, z), yaw, want: yaw, speed: 0, turn: 0, alive: true, hidden: false, herd: 0, lookWeight: 0, lookTarget: new Vector3(),
    mesh: { visible: true, removeFromParent: () => { log.push('removed'); } },
    place: (px, pz, pyaw) => { self.position.set(px, self.position.y, pz); self.yaw = pyaw; },
    setDrawLod: () => undefined, sampleTerrain: () => { self.position.y = Math.sin(self.position.x * 0.1) + Math.cos(self.position.z * 0.07); },
    update: dt => {
      const d = Math.atan2(Math.sin(self.want - self.yaw), Math.cos(self.want - self.yaw));
      self.yaw += Math.max(-self.turn * dt, Math.min(self.turn * dt, d));
      self.position.x += Math.sin(self.yaw) * self.speed * dt; self.position.z += Math.cos(self.yaw) * self.speed * dt;
    },
    setMotion: (want, speed, turn) => { self.want = want; self.speed = speed; self.turn = turn; },
  };
  log.push(`spawn ${kind}`);
  return self;
}

interface Page { readonly ctx: ShardContext; readonly scope: Scope; readonly player: Vector3; readonly sky: { night: number }; readonly log: string[]; bodies: Body[]; quest: { readonly flags: Flags; current: { id: string } | null } }
function page(name: string, guides?: unknown): Page {
  const scope = new Scope(name), flags = new Flags(`chunk://local/${name}`, false), log: string[] = [], player = new Vector3(0, 0, -120);
  const sky = { night: 1 }, quest = { def: { id: 'warden' }, flags, current: { id: 'follow' } as { id: string } | null, isComplete: false };
  const out: Page = { scope, player, sky, log, bodies: [], quest, ctx: undefined as unknown as ShardContext };
  const animals = { animals: [] as Body[], onSound: (sound: string, at: Vector3) => { log.push(`sound ${sound} ${at.x.toFixed(6)} ${at.z.toFixed(6)}`); },
    spawn: (kind: string, x: number, z: number, yaw: number, variant?: string): Body => {
      const made = body(`${kind}:${variant ?? ''}`, x, z, yaw, log); out.bodies.push(made); animals.animals.push(made); return made; } };
  const runtime = { hooks: {} as { worldUpdate?: (dt: number, t: number) => void }, world: { player: { position: player }, sky: { dayNight: sky } },
    play: { animals, hud: { toast: (text: string) => { log.push(`toast ${text}`); } }, music: { sting: () => undefined }, inventory: {} } };
  const ctx = { scope, game: { runtime }, product: { shardfile: { quests: guides === undefined ? {} : { guides }, rows: { species: [{ id: 'wild.deer', kind: 'deer' }] } } } } as unknown as ShardContext;
  Object.assign(out, { ctx });
  publishBoundQuest(scope, quest as never);
  const effects = (channel: 'leadAppear' | 'leadDone'): void => {
    commitQuestEffects(ctx, 'warden', channel === 'leadAppear' ? [{ kind: 'toast', text: APPEAR }] : [{ kind: 'flag', flag: 'followed:pale' }, { kind: 'toast', text: DONE }]);
  };
  // the old lead's chapter: its projection (the shard's lead program, here the walk it ports) and its decision rows' effects
  const walk: GuideWalkState = { i: 0, mode: 0, elapsed: 0 };
  publishBoundChapter(scope, 'warden', { quest, line: { active: quest }, project: (_signal: string, input: Readonly<Record<string, number>>) => {
    Object.assign(walk, { i: input['i'], mode: input['mode'], elapsed: input['elapsed'] });
    const on = quest.current?.id === 'follow' && (input['night'] ?? 0) > 0.5;
    const event = guideStep({ path: PATH, ...WALK }, walk, on, input['dt'] ?? 0, { x: input['playerX'] ?? 0, z: input['playerZ'] ?? 0 }, { x: input['atX'] ?? 0, z: input['atZ'] ?? 0 });
    if (event === GUIDE_EVENT.appear) effects('leadAppear');
    if (event === GUIDE_EVENT.done) effects('leadDone');
    return { i: walk.i, mode: walk.mode, elapsed: walk.elapsed, event };
  } } as never);
  return out;
}
const ROW = { id: 'pale', quest: 'warden', step: 'follow', when: { world: { night: true } }, species: 'wild.deer', variant: 'ghost', path: PATH, ...WALK,
  motion: MOTION, sound: 'call', appear: { toast: APPEAR }, done: { sets: ['followed:pale'], toast: DONE } };

test('a guide row plays its walk, body, effects and moments as the chapter lead did, frame by frame', () => {
  const old = page('guide-old'), next = page('guide-new', [ROW]);
  const lead = installChapterLead(old.ctx, { leadPage: { quest: 'warden', signal: 'lead', actor: { kind: 'deer', variant: 'ghost' }, path: PATH, motion: MOTION, sound: 'call',
    puffs: { color: [1, 1, 1], count: 3, height: 1, appear: [1, 2, 0.5, 0.7], fade: [1, 2, 0.5, 0.7] } } });
  installQuestGuides(next.ctx);
  const step = next.ctx.game.runtime?.hooks.worldUpdate;
  if (step === undefined) throw new Error('the guides chain no world update');
  const moments = pageMoments(next.scope, 'quest.guides.pale'), out = new Float64Array(5 + 4 * 8);
  const oldMoments: number[][] = [];
  let seen = 0, frames = 0, worst = 0, appeared = 0, faded = 0;
  // a walk: the player comes down the road, stops, follows each point; dusk falls mid-way and night comes back
  const dts = [1 / 60, 1 / 30, 1 / 144, 0.05, 1 / 60];
  let t = 0;
  for (let f = 0; f < 60 * 75; f++) {
    const dt = dts[f % dts.length] ?? 1 / 60; t += dt;
    const s = t, target = PATH[Math.min(PATH.length - 1, Math.floor(s / 12))] ?? [0, 0];
    for (const p of [old, next]) {
      p.player.x += Math.max(-6 * dt, Math.min(6 * dt, target[0] - 2 - p.player.x));
      p.player.z += Math.max(-6 * dt, Math.min(6 * dt, target[1] - 6 - p.player.z));
      p.sky.night = s > 30 && s < 34 ? 0.2 : 0.9;
    }
    lead.update(dt, t); step(dt, t);
    for (const puff of lead.takePuffs()) oldMoments.push([puff.kind === 'appear' ? 1 : 2, puff.x, puff.y, puff.z]);
    moments?.write(out);
    // the new moments past those already read, against the old puffs in order
    const count = out[4] ?? 0;
    for (; seen < count; seen++) {
      const at = 5 + (seen % 8) * 4, want = oldMoments[seen];
      expect(want, `moment ${String(seen)}`).toBeDefined();
      for (let k = 0; k < 4; k++) worst = Math.max(worst, Math.abs((out[at + k] ?? Number.NaN) - (want?.[k] ?? Number.NaN)));
      if (out[at] === 1) appeared++; else faded++;
    }
    expect(seen).toBe(oldMoments.length);
    const a = old.bodies.at(-1), b = next.bodies.at(-1);
    expect(next.bodies.length).toBe(old.bodies.length);
    if (a !== undefined && b !== undefined) {
      worst = Math.max(worst, a.position.distanceTo(b.position), Math.abs(a.yaw - b.yaw), Math.abs(a.lookWeight - b.lookWeight));
      expect(b.mesh.visible).toBe(a.mesh.visible); expect(b.alive).toBe(a.alive);
      // the live head: shown, and the body's place
      if (b.alive) expect([out[0], out[1], out[2], out[3]]).toEqual([b.mesh.visible ? 1 : 0, b.position.x, b.position.y, b.position.z]);
    }
    expect(chapterLeadPosition(next.scope, 'warden')?.toArray()).toEqual(chapterLeadPosition(old.scope, 'warden')?.toArray());
    frames++;
  }
  expect(next.log).toEqual(old.log);
  expect(next.quest.flags.has('followed:pale')).toBe(true);
  expect(old.quest.flags.has('followed:pale')).toBe(true);
  // it appeared, faded between points, was cancelled at dusk, and finished
  expect(appeared).toBeGreaterThan(2); expect(faded).toBeGreaterThan(2);
  expect(next.log.filter(line => line === `toast ${APPEAR}`).length).toBeGreaterThan(1);
  expect(next.log).toContain(`toast ${DONE}`);
  expect(worst).toBe(0);
  expect(frames).toBe(60 * 75);
  old.scope.dispose(); next.scope.dispose();
});

test('guide rows: none on a section without them; a world part a page cannot read is refused', () => {
  expect(questGuideRows({})).toEqual([]);
  expect(questGuideRows({ guides: [ROW] })).toHaveLength(1);
  expect(() => questGuideRows({ guides: [{ ...ROW, when: { world: { tide: { min: 0 } } } }] })).toThrow(/world part/u);
});
