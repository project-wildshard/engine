// HOST-AUDIT HA17 (lane ha17-3): the page's riding session from a species `mount` row. The session the page rides by is
// the mount session's rows with the mount's speeds, thrown hit and roads; the plan rides it as the `riding.session` row
// its file stood for and publishes its taming as the `taming.entry` row did.
import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ClientRidingSessionRows } from '@wildshard/format/riding';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { MOUNT_SESSION_FILE, mountSessionOf, pageRidingRows, type MountSessionRows } from '../src/shared/game/riding/mountSession';
import { withMountSession } from '../src/client/game/shardfile/clientPlan';

const ROAD: [number, number][] = [[0, 10], [0, 0], [-5, -5]];
const TAGS = { tags: [{ id: 'road', meaning: 'a road the reins keep to' }],
  points: ROAD.map(([x, z], i) => ({ id: `road.${String(i)}`, at: [x, 0, z], tags: ['road'] })),
  links: ROAD.slice(1).map((_, i) => ({ from: `road.${String(i)}`, to: `road.${String(i + 1)}`, tags: ['road'] })) };
/** Plain fixture rows standing for admitted ones: the reader copies them, it does not interpret them. */
const rows = <T,>(value: object): T => value as T;
const THROWN = { damage: 6, label: 'Thrown from the saddle' };
/** Every session field the page reads, as opaque markers: the reader copies, it does not interpret. */
const SESSION = rows<MountSessionRows>({ owner: 'zone.riding', preset: rows({ mountableLabel: 'Horse' }),
  programs: rows({ initial: { trust: 0 } }), rest: { x: 1, z: 2, face: { x: 3, z: 4 } },
  taming: { binding: rows({ upgradeKind: 'bonded' }), rail: { x: 5, z: 6 }, publish: 'riding', object: 'ride' },
  naming: rows({ action: 'save', bondedFeat: 'tame' }) });
type Species = Shardfile['rows']['species'][number];
function shard(...species: Partial<Species>[]): Pick<Shardfile, 'rows'> {
  return { rows: rows<Shardfile['rows']>({ species }) };
}
const horse = (mount: Partial<NonNullable<Species['mount']>>): Partial<Species> =>
  ({ id: 'horse', mount: { gaits: { walk: 1.5, gallop: 11 }, thrown: THROWN, roads: 'road', ...mount } });

test('HA17: the page rides a mount session with the mount\'s speeds, thrown hit and roads', () => {
  const ridden = pageRidingRows(shard({ id: 'wolf' }, horse({ session: SESSION })), TAGS, null);
  expect(ridden).toEqual({ preset: SESSION.preset, programs: SESSION.programs, rest: SESSION.rest,
    taming: { binding: SESSION.taming.binding, rail: SESSION.taming.rail }, naming: SESSION.naming,
    // a mount with no trot or canter rides them at the gait below
    profile: { speeds: { walk: 1.5, trot: 1.5, canter: 1.5, gallop: 11 }, thrownDamage: 6, thrownLabel: 'Thrown from the saddle' },
    roads: [ROAD] });
  const gaited = pageRidingRows(shard(horse({ gaits: { walk: 1.5, trot: 4, canter: 7, gallop: 11 }, roads: 'lane', session: SESSION })), TAGS, null);
  expect(gaited.profile.speeds).toEqual({ walk: 1.5, trot: 4, canter: 7, gallop: 11 });
  expect(gaited.roads).toEqual([]);
  expect(() => pageRidingRows(shard({ id: 'wolf' }), TAGS, null)).toThrow('needs its file or a mount session');
  // a mount whose server never throws its rider: the page's thrown hit is the session's
  const { thrown: _thrown, ...serverless } = horse({ session: { ...SESSION, thrown: { damage: 9, label: 'Down' } } }).mount ?? { gaits: { walk: 1, gallop: 2 } };
  expect(pageRidingRows(shard({ id: 'horse', mount: serverless }), TAGS, null).profile).toMatchObject({ thrownDamage: 9, thrownLabel: 'Down' });
});

test('HA17: a session file without speeds or roads takes the mount\'s; one with them is read as written', () => {
  const file = rows<ClientRidingSessionRows>({ preset: SESSION.preset, rest: SESSION.rest, naming: SESSION.naming });
  const filled = pageRidingRows(shard(horse({})), TAGS, file);
  expect(filled.profile.thrownLabel).toBe('Thrown from the saddle'); expect(filled.roads).toEqual([ROAD]);
  const own = { speeds: { walk: 1, trot: 2, canter: 3, gallop: 4 }, thrownDamage: 1, thrownLabel: 'Off' };
  expect(pageRidingRows(shard(horse({})), TAGS, { ...file, profile: own, roads: [] })).toEqual({ ...file, profile: own, roads: [] });
});

test('HA17: the plan rides the mount session under its owner and publishes its taming', () => {
  const plan: ClientFeatureRow[] = [{ kind: 'strings.register' }];
  expect(withMountSession(plan, shard(horse({})))).toBe(plan);
  expect(withMountSession(plan, shard(horse({ session: SESSION })))).toEqual([...plan,
    { kind: 'riding.session', file: MOUNT_SESSION_FILE, owner: 'zone.riding' },
    { kind: 'taming.entry', riding: 'zone.riding', publish: 'riding', object: 'ride' }]);
  const { owner: _owner, ...ownerless } = SESSION, quiet = rows<MountSessionRows>({ ...ownerless, taming: { binding: SESSION.taming.binding, rail: SESSION.taming.rail } });
  expect(withMountSession(plan, shard(horse({ session: quiet })))).toEqual([...plan, { kind: 'riding.session', file: MOUNT_SESSION_FILE }]);
  expect(() => withMountSession([{ kind: 'riding.session', file: 'riding/session.json' }], shard(horse({ session: SESSION }))))
    .toThrow('both ride');
  expect(mountSessionOf(shard(horse({ session: SESSION })))?.species.id).toBe('horse');
});
