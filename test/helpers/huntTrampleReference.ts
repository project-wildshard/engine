import { HUNT_TRAMPLE, type HuntTrampleLaw } from '../../src/server/game/population/huntTrample';

// HOST-AUDIT HA17 (lane ha17-7): the hunt trample law's TS reference over the packed words (huntTrample.ts), the law its
// AS twin answers. A body presses the grass when it is of a trampling kind, alive, at least the row's speed and within
// its range of the nearest player: its radius by its scale, its strength by its speed (full at the row's), its push along
// its heading. The same operations in the same order as the host's own loop, so the same doubles. `seen` counts the
// calls and pushes; `turned` pushes across the heading, not along it (a red).
export function huntTrampleReference(seen: { calls: number; bodies: number; pushes: number } = { calls: 0, bodies: 0, pushes: 0 }, turned = false): HuntTrampleLaw {
  const { header: H, in: I, out: O, head, stride } = HUNT_TRAMPLE;
  return { trample: (words, count) => {
    if (!Number.isSafeInteger(count) || count < 0 || count > HUNT_TRAMPLE.bodies || words.length < head + count * stride) throw new Error('Invalid hunt trample batch');
    const minSpeed = words[H.minSpeed] ?? Number.NaN, range = words[H.range] ?? Number.NaN, fullSpeed = words[H.fullSpeed] ?? Number.NaN;
    seen.calls++;
    for (let body = 0; body < count; body++) {
      const at = head + body * stride, w = (offset: number): number => words[at + offset] ?? Number.NaN;
      const radius = w(I.radius), speed = w(I.speed), x = w(I.x), z = w(I.z), yaw = w(I.yaw);
      const push = !Number.isNaN(radius) && w(I.alive) === 1 && !(speed < minSpeed) && !(Math.hypot(x - w(I.playerX), z - w(I.playerZ)) > range);
      words[at + O.push] = push ? 1 : 0;
      words[at + O.radius] = radius * w(I.scale); words[at + O.strength] = Math.min(1, speed / fullSpeed);
      words[at + O.vx] = (turned ? Math.cos(yaw) : Math.sin(yaw)) * speed; words[at + O.vz] = (turned ? -Math.sin(yaw) : Math.cos(yaw)) * speed;
      seen.bodies++; if (push) seen.pushes++;
    }
  } };
}
