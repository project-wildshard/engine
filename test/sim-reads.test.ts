// WASM-HOST H18 (W18): what the sim reads of a body or a slot runs on the server as a stateless v2 project module, never
// a view module. A species read sets each body's yOffset and carries a per-body value as a named column; a slot read
// eases a lent cell; both run on their own 10 Hz ticks, save their carries and restore them. The guests are sharddev's
// real v2 builds (test/fixtures/wasm/sim-read-*.json keep their sources); the shard is a tiny made-up one.
// oxlint-disable-next-line import/no-nodejs-modules -- The cell runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs'

import { returnProjectionV2Layout } from '@wildshard/format/returnProjectionV2'
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2'
import { expect, test } from 'vitest'

import {
  installSimReads,
  lendSimReadSlot,
  simReadCovers,
  simReadRows,
  SimRead,
  type SimReadRow,
} from '../src/server/game/shardfile/simReads'
import {
  openCellWorld,
  type CellWorld,
} from '../src/server/host/standalone/cellWorld'
import { loadRapier } from '../src/shared/engine/physics/rapier'
import { SaveStore } from '../src/shared/engine/saves/store'
import { emptyShardfile } from '../src/shared/host/author'
import { hashImmutableBytes } from '../src/shared/host/immutable'
import { SIM_LEVEL } from './fixtures/sim-level/level'

const rapier = loadRapier(
  Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')),
)
const wasm = (name: string): Uint8Array =>
  Uint8Array.from(
    readFileSync(new URL(`./fixtures/wasm/${name}.wasm`, import.meta.url)),
  )
function projection(
  name: string,
  fields: readonly string[],
  channels: readonly string[],
): SimReadRow['projection'] {
  const bytes = wasm(name),
    layout = returnProjectionV2Layout(fields.length, 1, channels.length)
  return {
    artifact: {
      abi: 2,
      minor: 0,
      compilerRevision: SCRIPT_V2_REVISIONS.compiler,
      admissionRevision: SCRIPT_V2_REVISIONS.admission,
      hash: hashImmutableBytes(bytes),
      lane: 'project',
      pages: 1,
      ioBytes: layout.bytes,
    },
    fields,
    signals: ['step'],
    channels,
    outputCapacity: channels.length,
    bytes: btoa(Array.from(bytes, byte => String.fromCodePoint(byte)).join('')),
  }
}
const SINK: SimReadRow = {
  id: 'dummy.heights',
  target: { kind: 'species', species: 'dummy', count: 4 },
  tick: 10,
  carry: ['sink'],
  projection: projection(
    'sim-read-sink',
    ['alive', 'carry:sink', 'dt', 'ground', 'mem:rise'],
    ['carry:sink', 'yOffset'],
  ),
}
const EASE: SimReadRow = {
  id: 'fight.pose',
  target: { kind: 'slot', slot: 'fight.frame' },
  tick: 10,
  carry: [],
  projection: projection(
    'sim-read-ease',
    ['dt', 'source:bend', 'source:target'],
    ['cell:bend'],
  ),
}

async function cell(): Promise<CellWorld> {
  const source = emptyShardfile({
    slug: 'reads-cell',
    name: 'Reads cell',
    author: 'Test',
    seed: 7,
    revision: 1,
  })
  const native = SIM_LEVEL.entities[0]
  if (native === undefined) throw new Error('Missing creature fixture')
  source.rows.species = [
    {
      id: 'dummy',
      kind: 'boar',
      label: 'Dummy',
      aggressive: false,
      lockable: true,
      dims: structuredClone(native.spec.dims),
      variants: [
        {
          id: 'dummy',
          label: 'Dummy',
          rarity: 'common',
          weight: 1,
          scale: [1, 1],
          hp: 400,
          mods: structuredClone(native.spec.mods),
        },
      ],
    },
  ]
  source.creatures.spawns = [0, 1].map(index => ({
    id: `dummy.${String(index)}`,
    species: 'dummy',
    variant: 'dummy',
    brain: null,
    strike: null,
    seed: index + 1,
    scale: 1,
    at: [index * 4, 0, 6] as [number, number, number],
    yaw: 0,
  }))
  return openCellWorld(
    { instance: 'reads-cell' },
    {
      shard: source,
      assets: new Map(),
      sections: new Map(),
      rapier: await rapier,
    } as never,
    undefined,
    {
      saves: new SaveStore({ local: null, session: null }),
      lone: true,
      wholeSolids: true,
      pageless: true,
    },
  )
}
const body = (world: CellWorld, index: number) => {
  const found = world.host.entities.get(`dummy.${String(index)}`)
  if (found === undefined) throw new Error('Missing dummy')
  return found
}

test(
  "a species read sets each body's height on its own 10 Hz ticks and carries a dead body's sink",
  { timeout: 30_000 },
  async () => {
    const world = await cell()
    try {
      const [read] = installSimReads(world.host, [SINK])
      if (read === undefined) throw new Error('Missing read')
      expect(body(world, 0).species).toBe('dummy')
      body(world, 0).mem['rise'] = 0.5
      body(world, 1).alive = false
      const heights: number[] = []
      for (let tick = 0; tick < 36; tick++) {
        world.host.step(new Map())
        heights.push(body(world, 1).yOffset)
      }
      // the living dummy stands at its rise; the dead one sinks 1.1 per carried second, a tenth of a second a call
      expect(body(world, 0).yOffset).toBe(0.5)
      const changed = heights.flatMap((height, tick) =>
        tick > 0 && height !== heights[tick - 1] ? [tick] : [],
      )
      expect(changed.length).toBe(5)
      expect(changed.every(tick => (tick - (changed[0] ?? 0)) % 6 === 0)).toBe(
        true,
      )
      expect(body(world, 1).yOffset).toBeCloseTo(-1.1 * 0.6, 9)
      // its carries are named columns: a second read restored from them goes on where this one stopped
      const saved = read.snapshot(),
        again = new SimRead(SINK, world.host)
      expect(JSON.parse(saved)).toEqual({
        version: 1,
        strikes: 0,
        carries: [
          { id: 'dummy.0', seed: 1, values: { sink: 0 } },
          {
            id: 'dummy.1',
            seed: 2,
            values: { sink: expect.closeTo(0.6, 9) as number },
          },
        ],
      })
      again.restore(saved)
      expect(again.snapshot()).toBe(saved)
    } finally {
      world.dispose()
    }
  },
)

test(
  'a slot read eases the cell its owner lends, and nothing while none is lent',
  { timeout: 30_000 },
  async () => {
    const world = await cell()
    try {
      installSimReads(world.host, [EASE])
      for (let tick = 0; tick < 12; tick++) world.host.step(new Map())
      const bend = { value: 0 },
        back = lendSimReadSlot(world.host, 'fight.frame', {
          source: name => (name === 'bend' ? bend.value : 1),
          cell: name => {
            if (name !== 'bend') throw new Error(name)
            return bend
          },
        })
      for (let tick = 0; tick < 60; tick++) world.host.step(new Map())
      // ten calls, each a tenth of a second at 6 a second: each closes six tenths of what is left
      expect(bend.value).toBeCloseTo(1 - 0.4 ** 10, 12)
      back()
      bend.value = 0
      for (let tick = 0; tick < 12; tick++) world.host.step(new Map())
      expect(bend.value).toBe(0)
    } finally {
      world.dispose()
    }
  },
)

test('a read is refused when it writes what the sim does not read; covers names what it replaces', () => {
  expect(() =>
    simReadRows([
      { ...EASE, projection: { ...EASE.projection, channels: ['yOffset'] } },
    ]),
  ).toThrow('fight.pose writes no output yOffset')
  expect(() =>
    simReadRows([
      { ...SINK, projection: { ...SINK.projection, fields: ['source:bend'] } },
    ]),
  ).toThrow('reads no field source:bend')
  expect(() => simReadRows([{ ...SINK, tick: 30 }])).toThrow(
    'needs a written reason',
  )
  expect(() => simReadRows([SINK, { ...SINK, id: 'again' }])).toThrow(
    'repeats an id or a target',
  )
  const rows = simReadRows([SINK, EASE])
  expect([
    simReadCovers(rows, 'species', 'dummy'),
    simReadCovers(rows, 'slot', 'fight.frame'),
    simReadCovers(rows, 'species', 'boar'),
  ]).toEqual([true, true, false])
})
