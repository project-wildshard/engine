// HOST-AUDIT HA17 (lanes ha17-3, ha17-4): the page's riding session from a species `mount` row. The session the page rides
// by is the mount session's rows with the mount's speeds, thrown hit and roads; the plan rides it as the engine's own
// `riding.session` row and publishes its taming as its own `taming.entry` row. The format kinds and the file are deleted.
import { expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { mountSessionOf, pageRidingRows, type MountSessionRows } from '../src/shared/game/riding/mountSession';
import { pageHomes, withMountSession } from '../src/client/game/shardfile/clientPlan';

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
  const ridden = pageRidingRows(shard({ id: 'wolf' }, horse({ session: SESSION })), TAGS);
  expect(ridden).toEqual({ preset: SESSION.preset, programs: SESSION.programs, rest: SESSION.rest,
    taming: { binding: SESSION.taming.binding, rail: SESSION.taming.rail }, naming: SESSION.naming,
    // a mount with no trot or canter rides them at the gait below
    profile: { speeds: { walk: 1.5, trot: 1.5, canter: 1.5, gallop: 11 }, thrownDamage: 6, thrownLabel: 'Thrown from the saddle' },
    roads: [ROAD] });
  const gaited = pageRidingRows(shard(horse({ gaits: { walk: 1.5, trot: 4, canter: 7, gallop: 11 }, roads: 'lane', session: SESSION })), TAGS);
  expect(gaited.profile.speeds).toEqual({ walk: 1.5, trot: 4, canter: 7, gallop: 11 });
  expect(gaited.roads).toEqual([]);
  expect(() => pageRidingRows(shard({ id: 'wolf' }), TAGS)).toThrow('needs a mount session');
  // a mount whose server never throws its rider: the page's thrown hit is the session's
  const { thrown: _thrown, ...serverless } = horse({ session: { ...SESSION, thrown: { damage: 9, label: 'Down' } } }).mount ?? { gaits: { walk: 1, gallop: 2 } };
  expect(pageRidingRows(shard({ id: 'horse', mount: serverless }), TAGS).profile).toMatchObject({ thrownDamage: 9, thrownLabel: 'Down' });
});

test('HA17 (ha17-4): a plan naming the deleted riding session or taming entry kinds is refused by name', () => {
  // rows of format 0.118 (the delete drops the kinds, so typed loosely to read under both)
  for (const [row, said] of [[{ kind: 'riding.session', file: 'riding/session.json' }, 'session is the page'], [{ kind: 'taming.entry', riding: 'zone.riding', publish: 'riding' }, 'session publishes its taming']] as const)
    expect(() => pageHomes([row] as unknown as Parameters<typeof pageHomes>[0])).toThrow(`client/plan names ${row.kind}, deleted (HOST-AUDIT HA17): a species mount's ${said}`);
});

test('HA17: the plan rides the mount session under its owner and publishes its taming', () => {
  const features = [{ kind: 'strings.register' }, { kind: 'strings.register' }];
  expect(withMountSession(features, shard(horse({})))).toBe(features);
  // stood in after the plan's own rows (where a plan once named them), before the engine's appended ones
  expect(withMountSession(features, shard(horse({ session: SESSION })))).toEqual([...features,
    { kind: 'riding.session', owner: 'zone.riding' },
    { kind: 'taming.entry', riding: 'zone.riding', publish: 'riding', object: 'ride' }]);
  const { owner: _owner, ...ownerless } = SESSION, quiet = rows<MountSessionRows>({ ...ownerless, taming: { binding: SESSION.taming.binding, rail: SESSION.taming.rail } });
  expect(withMountSession(features, shard(horse({ session: quiet })))).toEqual([...features, { kind: 'riding.session' }]);
  expect(mountSessionOf(shard(horse({ session: SESSION })))?.species.id).toBe('horse');
});
