import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { heldArmsOf } from '../src/server/game/weapons/nativeHeld';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { mountedPlayerOf } from '../src/server/game/riding/native';
import { openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { admittedResidents, press, step } from './fixtures/engine-lift/residents';
import { fightFile, liveFights } from './fixtures/fightRows';
// HOST-AUDIT HA18 (lane f114-pins2): the Titan's files as his fight row names them (Nalati r29 renames them and stands the
// row from his encounter)
const FIGHTS = liveFights('nalati-grasslands'), TITAN_FIGHT = fightFile(FIGHTS, 'nalati.titan', 'fight'), TITAN_GEOMETRY = fightFile(FIGHTS, 'nalati.titan', 'geometry');

// HOST-AUDIT HA18 (lane f114): a rider who falls to the Storm Titan stands again as the old fight stood him, on his horse
// at the post with his quiver full. The brain's party placed him with no more than his position: Nalati's titan-on
// build left him on foot with the arrows he had spent, and its natural fight ran dry before the win (CI21 titan-verbs).
// Until the old fight's delete this compared the two sides line for line; the old side's answer is now the law.
const { input, open } = admittedResidents(['nalati-grasslands']);
const ROW = 'nalati.titan', GEOMETRY = TITAN_GEOMETRY;

interface Side { readonly live: NativeHeadlessResident; readonly state: () => string; readonly attempts: () => number; readonly cairn: { x: number; z: number } }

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
  const data = await readArenaScriptData(product, { fight: TITAN_FIGHT, geometry: GEOMETRY });
  const live = await open('nalati-grasslands', undefined);
  try {
    const owner = openArenaBrainOf(live.host); if (owner === undefined) throw new Error('No brain arena');
    const after = fallAndReturn({ live, state: () => owner.encounter.boss.state, attempts: () => owner.encounter.boss.attempts, cairn: data.arena.anchor });
    expect(after).toMatch(/arrows(\d+).*alivetrue mountedtrue attempts2/);
    const [, full, , arrows] = /full(\d+) spent(\d+) arrows(\d+)/.exec(after) ?? [];
    expect(arrows).toBe(full);
  } finally { live.dispose(); }
}, 120_000);
