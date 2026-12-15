import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { heldArmsOf } from '../src/server/game/weapons/nativeHeld';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { mountedPlayerOf } from '../src/server/game/riding/native';
import { openArenaOf } from '../src/server/game/boss/openArenaNative';
import { lendOpenArenaBrain, openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { admittedResidents, press, step } from './fixtures/engine-lift/residents';
import type { SimHost } from '../src/server/engine/sim';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { titanLawBrain, titanLawPoints, titanLawReference } from './helpers/titanLawBrain';

// HOST-AUDIT HA18 (lane f114): a rider who falls to the Storm Titan stands again as the old fight stood him, on his horse
// at the post with his quiver full. The brain's party placed him with no more than his position: Nalati's titan-on
// build left him on foot with the arrows he had spent, and its natural fight ran dry before the win (CI21 titan-verbs).
// The room compare (open-arena-brain-room) fights with a god and a refilled quiver, so it never saw a death.
const { input, open } = admittedResidents(['nalati-grasslands']);
const ROW = 'nalati.titan', GEOMETRY = 'combat/titan-geometry.json';

interface Side { readonly live: NativeHeadlessResident; readonly state: () => string; readonly attempts: () => number; readonly cairn: { x: number; z: number } }

async function side(brain: boolean, data: ArenaScriptData): Promise<Side> {
  const back = brain ? lendOpenArenaBrain(ROW, rows => {
    const row = titanLawBrain(rows, GEOMETRY), enter = `life.${rows.script.fight.retainEvents.step.enter}`, attack = rows.programs.attack;
    if (attack === undefined) throw new Error('The reference law runs over the attack program');
    const program = (host: SimHost): ReturnType<typeof titanLawReference> =>
      titanLawReference(rows, row, { author: ReturnProgram.page(attack, host.scope), ground: (x, z) => host.groundHeightAt(x, z) });
    return { brain: row, program, inArena: column => column(enter) === 1, ...titanLawPoints(rows) };
  }) : () => undefined;
  let live: NativeHeadlessResident;
  try { live = await open('nalati-grasslands', undefined); } finally { back(); }
  const cairn = data.arena.anchor;
  if (brain) {
    const owner = openArenaBrainOf(live.host); if (owner === undefined) throw new Error('No brain arena');
    return { live, state: () => owner.encounter.boss.state, attempts: () => owner.encounter.boss.attempts, cairn };
  }
  const owner = openArenaOf(live.host); if (owner === undefined) throw new Error('No arena');
  return { live, state: () => owner.boss.state, attempts: () => owner.boss.attempts, cairn };
}

/** Into the fight mounted, three arrows spent, then a fall: what the rider stands again with. */
function fallAndReturn(s: Side): string {
  const live = s.live, host = live.host, player = leadPlayer(host), mount = mountedPlayerOf(host), arms = heldArmsOf(host);
  if (mount?.mountables[0] === undefined || arms === undefined) throw new Error('No horse or no bow');
  step(live, 120);
  const horse = mount.mountables[0]; player.resetPose(horse.position, horse.yaw); mount.mount(horse.entityId);
  mount.teleport(s.cairn.x, s.cairn.z, 0);
  actRoutes(host).climate?.({ op: 'force', name: 'storm', at: .1 });
  // J295 (lane f114): the storm's start; he stays dormant until the tie (this waited 4,000 ticks a side for a change
  // that never came: 69 s on CI)
  step(live, 300);
  press(live, `${ROW}.tie`);
  for (let tick = 0; tick < 240 && s.state() !== 'fight'; tick++) live.step([{ kind: 'script', actorId: 'nalati.titan.skip', value: 1 }]);
  expect(s.state()).toBe('fight');
  const full = arms.of(player).arrows();
  for (let tick = 0; tick < 900 && arms.of(player).arrows() > full - 3; tick++)
    live.step([{ kind: 'player', moveX: 0, moveZ: 0, commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: 0, stickY: 0 }, yaw: 0, pitch: .3, ...tick % 120 < 90 ? { heavy: {} } : {} },
      { kind: 'script', actorId: 'nalati.weapon.aim', value: 1 }, { kind: 'script', actorId: 'nalati.weapon.pitch', value: .3 }]);
  const spent = arms.of(player).arrows();
  expect(spent).toBeLessThan(full);
  host.combat.hit({ source: 'env', sourceTags: ['creature.boar'], target: player.health, amount: 100000, point: player.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
  for (let tick = 0; tick < 1200 && !(player.health.alive && s.attempts() > 1); tick++) step(live);
  step(live, 30);
  const at = player.position;
  return `full${full} spent${spent} arrows${arms.of(player).arrows()} alive${player.health.alive} mounted${mount.mounted} attempts${s.attempts()} at${[at.x, at.z].map(n => n.toFixed(2)).join(',')} ${s.state()}`;
}

test('HA18 titan: a rider fallen to the brain stands again as the old fight stood him, mounted, his quiver full', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data);
  let before: string;
  try { before = fallAndReturn(old); } finally { old.live.dispose(); }
  expect(before).toMatch(/arrows(\d+).*alivetrue mountedtrue attempts2/);
  const [, full, , arrows] = /full(\d+) spent(\d+) arrows(\d+)/.exec(before) ?? [];
  expect(arrows).toBe(full);
  const brain = await side(true, data);
  try { expect(fallAndReturn(brain)).toBe(before); } finally { brain.live.dispose(); }
}, 300_000);
