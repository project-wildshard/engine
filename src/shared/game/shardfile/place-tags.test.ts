import { describe, expect, it } from 'vitest';
import { PlaceTagIndex, productPlaceTags, taggedRows, type PlacePose, type PlaceTagSource } from './placeTags';

const SECTION = {
  tags: [{ id: 'rest', meaning: 'a place to stand up' }, { id: 'skip', meaning: 'never open ground' }, { id: 'way', meaning: 'a walk' }],
  points: [
    { id: 'camp', at: [10, 2, -4], yaw: 1, tags: ['rest'] },
    { id: 'deck', at: [1, 0, 0], tags: ['rest'], on: { mover: 'ferry' } },
    { id: 'gate', at: [0, 0, 30], tags: ['way'] },
    { id: 'hill', at: [20, 5, 30], tags: ['way'] },
  ],
  links: [{ from: 'camp', to: 'gate', tags: ['way'] }, { from: 'gate', to: 'hill', cost: 5, oneWay: true }, { from: 'camp', to: 'hill', cost: 50 }],
  volumes: [
    { id: 'shaft', shape: { kind: 'cylinder', at: [0, 0, 0], radius: 2 }, tags: ['skip'] },
    { id: 'hut', shape: { kind: 'box', at: [50, 0, 0], half: [4, 3, 1], yaw: Math.PI / 2 }, tags: ['skip'] },
    { id: 'ball', shape: { kind: 'sphere', at: [0, 10, 0], radius: 1 }, tags: ['skip'], on: { mover: 'ferry' } },
  ],
};

describe('PlaceTagIndex (HOST-AUDIT HA8, world/tags)', () => {
  it('resolves points by id and tag, carrying a riding point with its mover', () => {
    let ferry: PlacePose | null = { x: 100, y: 1, z: 0, yaw: Math.PI / 2 };
    const index = new PlaceTagIndex(SECTION, [], { anchor: on => 'mover' in on && on.mover === 'ferry' ? ferry : null });
    expect(index.point('camp')?.pose).toEqual({ x: 10, y: 2, z: -4, yaw: 1 });
    const deck = index.point('deck')?.pose;
    expect(deck?.x).toBeCloseTo(100); expect(deck?.y).toBeCloseTo(1); expect(deck?.z).toBeCloseTo(-1); expect(deck?.yaw).toBeCloseTo(Math.PI / 2);
    expect(index.pointsTagged('rest').map(row => row.id)).toEqual(['camp', 'deck']);
    ferry = null;
    expect(index.point('deck')).toBeNull();
    expect(index.pointsTagged('rest').map(row => row.id)).toEqual(['camp']);
    expect(index.point('nowhere')).toBeUndefined();
  });

  it('answers which volumes hold a position: an endless column, a turned box, a riding sphere', () => {
    const index = new PlaceTagIndex(SECTION, [], { anchor: () => ({ x: 5, y: 0, z: 0, yaw: 0 }) });
    expect(index.volumesTagged('skip')).toEqual(['shaft', 'hut', 'ball']);
    expect(index.inVolume('shaft', 1, 900, 1)).toBe(true);
    expect(index.inVolume('shaft', 2, 0, 2)).toBe(false);
    // the hut is turned a quarter: its 4 m half runs along z now
    expect(index.inVolume('hut', 50.5, 0, 3.5)).toBe(true);
    expect(index.inVolume('hut', 53.5, 0, 0)).toBe(false);
    expect(index.inVolume('ball', 5, 10.5, 0)).toBe(true);
    expect(index.inVolume('ball', 0, 10, 0)).toBe(false);
    expect(index.volumeAt('skip', 0.5, -3, 0)).toBe('shaft');
    expect(index.tagsAt(0, 0, 0)).toEqual(['skip']);
    expect(index.volumeAt('rest', 0, 0, 0)).toBeUndefined();
  });

  it('walks the way graph: both ways unless one way, cheapest first', () => {
    const index = new PlaceTagIndex(SECTION);
    expect(index.arcsTagged('way')).toEqual(['camp>gate', 'gate>camp']);
    expect(index.route('camp', 'hill')).toEqual(['camp', 'gate', 'hill']);
    expect(index.route('hill', 'camp')).toEqual(['hill', 'camp']);
    expect(index.route('camp', 'nowhere')).toBeUndefined();
    expect(index.arcsFrom('hill').map(arc => arc.to)).toEqual(['camp']);
  });

  it('indexes placed rows by tag and refuses an undeclared one', () => {
    const rows = [...taggedRows('mover', [{ id: 'ferry', tags: ['way'] }, { id: 'lift' }]), ...taggedRows('prop collider', [{ id: 'rock', tags: ['skip', 'rest'] }])];
    const index = new PlaceTagIndex(SECTION, rows);
    expect(index.rowsTagged('skip')).toEqual([{ family: 'prop collider', id: 'rock', tags: ['skip', 'rest'] }]);
    expect(index.tagsOf('mover', 'ferry')).toEqual(['way']);
    expect(index.tagsOf('mover', 'lift')).toEqual([]);
    expect(() => new PlaceTagIndex(SECTION, taggedRows('mover', [{ id: 'x', tags: ['dock'] }]))).toThrow(/undeclared tag dock/u);
  });

  it('reads no section as an empty index', () => {
    const index = new PlaceTagIndex(undefined);
    expect(index.pointsTagged('rest')).toEqual([]);
    expect(index.declares('rest')).toBe(false);
  });

  it('reads a product: its section, its tagged rows in every family, and movers at rest', () => {
    const product: PlaceTagSource = {
      shardfile: { props: { colliders: [{ id: 'rock', tags: ['skip'] }] }, targets: { interactions: [] }, creatures: { spawns: [{ id: 'wolf', tags: ['rest'] }] },
        movers: [{ id: 'ferry', at: { x: 7, y: 0, z: 0 }, euler: { x: 0, y: 0, z: 0 }, tags: ['way'] }] } as unknown as PlaceTagSource['shardfile'],
      has: name => name === 'world/tags' || name === 'world/targets',
      section: name => name === 'world/tags' ? SECTION : { targets: [], spots: [{ id: 'nest', tags: ['rest'] }] },
    };
    const index = productPlaceTags(product);
    expect(index.rowsTagged('rest').map(row => `${row.family} ${row.id}`)).toEqual(['creature spawn wolf', 'world spot nest']);
    expect(index.rowsTagged('skip').map(row => row.id)).toEqual(['rock']);
    expect(index.point('deck')?.pose.x).toBe(8);
  });

  it('refuses a malformed section', () => {
    expect(() => new PlaceTagIndex({ tags: [{ id: 'Bad Tag', meaning: 'x' }] })).toThrow();
  });
});
