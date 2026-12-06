// WASM-HOST H8 (W9, W28): the H14 demo's combo row (shard-script-demo's ring-a.as, test/fixtures/script-demo) runs on
// the sim lane at 10 Hz, with its seats' input edges, in a dedicated cell and in the in-page server, and both give the
// same outputs. Both hosts open a world through `openCellWorld`; a room holds every solid and no page (openWorld.ts),
// the page's server neither (gridServer.ts). A tiny made-up shard: four dummies in one spawn group, the steer move
// they drive and the public fields they write. The guest is sharddev's real v2 build, frozen like the skitterer's.
// oxlint-disable-next-line import/no-nodejs-modules -- The cell runs the shipped Rapier bytes; the guest's source is a fixture.
import { readFileSync } from 'node:fs'

import { parseActorMoves } from '@wildshard/format/actorMoves'
import { buildDecisionRegistries } from '@wildshard/format/decisionBindings'
import { parseDecisionScripts } from '@wildshard/format/decisionScripts'
import { SCRIPT_V1_LAYOUT } from '@wildshard/format/scriptAbiV1'
import { expect, test } from 'vitest'

import {
  openCellWorld,
  type CellWorld,
} from '../src/server/host/standalone/cellWorld'
import { loadRapier } from '../src/shared/engine/physics/rapier'
import { SaveStore } from '../src/shared/engine/saves/store'
import { emptyShardfile } from '../src/shared/host/author'
import { pinnedDecisionRows } from './fixtures/sdk-built/scriptGuests'
import { SIM_LEVEL } from './fixtures/sim-level/level'

import type { NetCommand } from '@wildshard/wire/netCommand'

const rapier = loadRapier(
  Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')),
)
const SOURCE = readFileSync(
  new URL('./fixtures/script-demo/ring-a.as', import.meta.url),
  'utf8',
)
const DUMMIES = 4,
  HOME = [0, 6] as const,
  PLAYER = 'p'
const dummy = (index: number): string => `dummy.${String(index)}`
const MOVES = [
  {
    id: 'combo.steer',
    kind: 'steer',
    speed: 7,
    turn: 6,
    ground: true,
    fields: { yaw: 'yaw', speed: 'speed', turn: 'turn' },
  },
]
const ROW = {
  id: 'script-demo.ring-a.decision',
  abi: '2.0',
  side: 'sim',
  module: `blobs/wasm/${'0'.repeat(64)}.wasm`,
  source: 'behaviour/ring-a.as',
  binding: { spawnGroup: 'combo.ring' },
  pages: 1,
  onFail: 'hold',
  on: ['start', 'tick', 'stop'],
  tick: 10,
  inputs: true,
  actors: Object.fromEntries(
    Array.from({ length: DUMMIES }, (_, index) => [
      `body${String(index)}`,
      dummy(index),
    ]),
  ),
  reads: ['x', 'z', 'random'],
  commands: ['move', 'field', 'stop'],
  moves: { steer: 'combo.steer' },
  fields: { yaw: 'yaw', speed: 'speed', turn: 'turn', combo: 'combo' },
  strikes: {},
  params: {
    homeX: HOME[0],
    homeZ: HOME[1],
    leash: 7,
    stroll: 1.6,
    flee: 6.5,
    fleeFor: 1.2,
    reach: 4,
    window: 1.5,
  },
  stateVersion: 1,
  state: [
    {
      name: 'heading',
      type: 'f64',
      default: 0,
      min: -4,
      max: 4,
      scope: 'actor',
    },
    { name: 'combo', type: 'i32', default: 0, min: 0, max: 3, scope: 'actor' },
    { name: 'idle', type: 'f64', default: 0, min: 0, max: 600, scope: 'actor' },
    { name: 'flee', type: 'f64', default: 0, min: 0, max: 10, scope: 'actor' },
  ],
}

async function shard() {
  const source = emptyShardfile({
    slug: 'combo-cell',
    name: 'Combo cell',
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
  source.creatures.spawns = Array.from({ length: DUMMIES }, (_, index) => ({
    id: dummy(index),
    species: 'dummy',
    variant: 'dummy',
    brain: null,
    strike: null,
    seed: index + 1,
    scale: 1,
    at: [HOME[0] + (index - 1.5) * 3, 0, HOME[1]] as [number, number, number],
    yaw: 0,
    group: 'combo.ring',
  }))
  source.state.shared = [
    {
      id: 7101,
      name: 'yaw',
      type: 'f64',
      privacy: 'public',
      default: 0,
      min: -4,
      max: 4,
    },
    {
      id: 7102,
      name: 'speed',
      type: 'f64',
      privacy: 'public',
      default: 0,
      min: 0,
      max: 10,
    },
    {
      id: 7103,
      name: 'turn',
      type: 'f64',
      privacy: 'public',
      default: 0,
      min: -10,
      max: 10,
    },
    {
      id: 7104,
      name: 'combo',
      type: 'i32',
      privacy: 'public',
      default: 0,
      min: 0,
      max: 3,
    },
  ]
  const moves = parseActorMoves(MOVES),
    registries = buildDecisionRegistries(
      source,
      moves,
      undefined,
      [],
      parseDecisionScripts([ROW]),
    )
  const built = await pinnedDecisionRows(
    [ROW],
    registries,
    new Map([['behaviour/ring-a.as', SOURCE]]),
    { asLineCeiling: 256 },
  )
  const row = built.rows[0],
    blob = built.blobs[0]
  if (row === undefined || blob === undefined)
    throw new Error('Missing frozen combo row')
  const sections = new Map<string, unknown>([
    ['sim/scripts', parseDecisionScripts([row])],
    ['actors/moves', moves],
  ])
  return {
    shard: source,
    assets: new Map([
      [row.module.slice('blobs/wasm/'.length, -'.wasm'.length), blob.bytes],
    ]),
    sections,
    rapier: await rapier,
  }
}

let seq = 0
/** The player's command this tick: an attack aimed at dummy 1 on three ticks, else idle. */
function command(cell: CellWorld, tick: number): NetCommand {
  const idle: NetCommand = {
    seq: ++seq,
    viewTick: 0,
    steer: { keyX: 0, keyY: 0, stickX: 0, stickY: 0 },
    yaw: 0,
    pitch: 0,
    buttons: 0,
  }
  if (![20, 26, 32].includes(tick)) return idle
  const me = cell.host.players.get(PLAYER)?.position,
    at = cell.host.entities.get(dummy(1))?.position
  if (me === undefined || at === undefined)
    throw new Error('Missing player or dummy')
  const dx = at.x - me.x,
    dz = at.z - me.z,
    far = Math.hypot(dx, dz)
  return {
    ...idle,
    attack: {
      aim: {
        origin: { x: me.x, y: me.y + 1.5, z: me.z },
        direction: { x: dx / far, y: 0, z: dz / far },
      },
    },
  }
}
/** The decision owner's continuation, as a save holds it. */
function continuation(cell: CellWorld): string {
  const adapters = (
    cell.host as unknown as {
      readonly adapters: ReadonlyMap<string, { snapshot: () => unknown }>
    }
  ).adapters
  const saved = adapters.get('decision.declared')?.snapshot()
  if (typeof saved !== 'string') throw new Error('Missing decision owner')
  return saved
}
/** Its public fields as [actor handle, field id, value]. */
const decisionFields = (
  cell: CellWorld,
): readonly (readonly [number, number, number])[] =>
  (JSON.parse(continuation(cell)) as { fields: [number, number, number][] })
    .fields
/** Each tick, every dummy's position (to the millimetre) and every public field the row wrote. */
async function run(
  options: Parameters<typeof openCellWorld>[3],
): Promise<{
  readonly trace: string[]
  readonly combos: number[]
  readonly columns: string[][]
  readonly bytes: boolean
}> {
  const input = await shard()
  const cell = await openCellWorld(
    { instance: 'combo-cell' },
    input as never,
    undefined,
    options,
  )
  try {
    cell.host.addPlayer(PLAYER, { x: HOME[0] - 1.5, y: 0, z: HOME[1] - 2 })
    const trace: string[] = [],
      combos: number[] = []
    for (let tick = 0; tick < 120; tick++) {
      cell.host.step(new Map([[PLAYER, command(cell, tick)]]))
      const bodies = Array.from({ length: DUMMIES }, (_, index) => {
        const body = cell.host.entities.get(dummy(index))
        if (body === undefined) throw new Error('Missing dummy')
        return `${body.position.x.toFixed(3)},${body.position.z.toFixed(3)}`
      })
      const fields = decisionFields(cell)
      trace.push(
        `${bodies.join(' ')} | ${fields.map(([actor, field, value]) => `${String(actor)}.${String(field)}=${value.toFixed(4)}`).join(' ')}`,
      )
      combos.push(
        Math.max(
          0,
          ...fields
            .filter(([, field]) => field === 7104)
            .map(([, , value]) => value),
        ),
      )
    }
    // its state is H7's declared columns, one per declared name per dummy, never guest memory
    const { contract: _contract, ...saved } = JSON.parse(
      continuation(cell),
    ) as {
      contract: unknown
      decision: { bindings: { slots: Record<string, number> }[] }
    }
    return {
      trace,
      combos,
      columns: saved.decision.bindings.map(binding =>
        Object.keys(binding.slots),
      ),
      bytes: /memory|pages|bytes/u.test(JSON.stringify(saved)),
    }
  } finally {
    cell.dispose()
  }
}

test(
  'the combo row gives the same outputs in a dedicated cell and in the in-page server',
  { timeout: 60_000 },
  async () => {
    const saves = (): SaveStore => new SaveStore({ local: null, session: null })
    const room = await run({
        saves: saves(),
        lone: true,
        wholeSolids: true,
        pageless: true,
      }),
      page = await run({ saves: saves(), lone: true })
    expect(page.trace).toEqual(room.trace)
    expect(page.columns).toEqual(room.columns)
    // the row writes its fields only on its 10 Hz ticks (every sixth 60 Hz step), and the dummies steer by them
    const written = room.trace
      .map(line => line.split(' | ')[1])
      .flatMap((fields, tick, all) =>
        tick > 0 && fields !== all[tick - 1] ? [tick] : [],
      )
    expect(written.length).toBeGreaterThan(5)
    expect(
      written.every(
        tick =>
          (tick - (written[0] ?? 0)) % SCRIPT_V1_LAYOUT.decisionDivisor === 0,
      ),
    ).toBe(true)
    expect(
      new Set(room.trace.map(line => line.split(' | ')[0])).size,
    ).toBeGreaterThan(60)
    // three aimed attacks count up the combo, one per press, and land it (3), which the guest then spends on a flee
    expect(room.combos.slice(0, 20).every(value => value === 0)).toBe(true)
    expect([...new Set(room.combos)].slice(0, 4)).toEqual([0, 1, 2, 3])
    expect(room.columns).toEqual(
      Array.from({ length: DUMMIES }, () =>
        ROW.state.map(column => column.name),
      ),
    )
    expect(room.bytes).toBe(false)
  },
)
