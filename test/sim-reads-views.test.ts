// WASM-HOST H18 (W18): once a product's sim reads cover Nalati's balbals and the Titan fight's frame slot, the server admits
// neither view module (nalati.creature-views, nalati.titan-view) and runs the project modules instead. The Nalati pin
// boots as a cell does (whole solids, no page) with Nalati's own two sim reads beside its own sections, compiled from
// its sources (test/fixtures/wasm/nalati-*.json). Until the pinned product lists them (H13's format release, H19),
// test/script-parity.test.ts keeps the two view modules as known lines.
// oxlint-disable-next-line import/no-nodejs-modules -- The cell boots the shipped product bytes and physics module.
import { existsSync, readFileSync } from 'node:fs'

import { ARENA_VIEW } from '@wildshard/format/arenaView'
import { returnProjectionV2Layout } from '@wildshard/format/returnProjectionV2'
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2'
import { expect, test } from 'vitest'

import { loadHeadlessFolder } from '../src/server/host/headlessFolder'
import { openCellWorld } from '../src/server/host/standalone/cellWorld'
import { loadRapier } from '../src/shared/engine/physics/rapier'
import { SaveStore } from '../src/shared/engine/saves/store'
import {
  armScriptCensus,
  takeScriptCensus,
} from '../src/shared/engine/script/scriptCensus'
import { hashImmutableBytes } from '../src/shared/host/immutable'
import { builtFolder, runtimeAssets } from './fixtures/engine-lift/folder'

import type { SimReadRow } from '../src/server/game/shardfile/simReads'

const SLUG = 'nalati-grasslands',
  HASH = /([0-9a-f]{64})/u
function projection(
  name: string,
  fields: readonly string[],
  channels: readonly string[],
): SimReadRow['projection'] {
  const bytes = Uint8Array.from(
      readFileSync(new URL(`./fixtures/wasm/${name}.wasm`, import.meta.url)),
    ),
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
    fields: [...fields],
    signals: ['step'],
    channels: [...channels],
    outputCapacity: channels.length,
    bytes: btoa(Array.from(bytes, byte => String.fromCodePoint(byte)).join('')),
  }
}
const { sources, cells } = ARENA_VIEW
const life = (field: string): string => `source:${sources.life}/tell${field}`,
  pose = (field: string): string => `source:${sources.pose}/${field}`
// Nalati's own rows (shard-nalati src/generators/simReads.ts), over its modules as sharddev compiles them
const READS: readonly SimReadRow[] = [
  {
    id: 'nalati.balbal-heights',
    target: { kind: 'species', species: 'balbal', count: 16 },
    tick: 10,
    carry: ['dead'],
    projection: projection(
      'plains-balbal-heights',
      [
        'alive',
        'carry:dead',
        'dt',
        'ground',
        'mem:field',
        'mem:floorY',
        'mem:rise',
        'scale',
      ],
      ['carry:dead', 'yOffset'],
    ),
  },
  {
    id: 'nalati.titan-pose',
    target: { kind: 'slot', slot: ARENA_VIEW.slot },
    tick: 30,
    tickReason: 'the eased pose feeds the next fight decisions',
    carry: [],
    projection: projection(
      'plains-titan-pose',
      [
        'dt',
        life('alpha'),
        life('bend'),
        life('bendRate'),
        life('castL'),
        life('raise'),
        life('raiseRate'),
        life('struck'),
        pose('bend'),
        pose('castL'),
        pose('raise'),
      ],
      [
        `cell:${cells.alpha}`,
        `cell:${cells.struck}`,
        `cell:${cells.bend}`,
        `cell:${cells.castL}`,
        `cell:${cells.raise}`,
      ],
    ),
  },
]

test(
  'Nalati with sim reads runs no view module on the server',
  { timeout: 180_000 },
  async () => {
    const directory = builtFolder(SLUG)
    if (!existsSync(directory))
      throw new Error(`${SLUG} is pinned but not installed: pnpm pins`)
    const product = await loadHeadlessFolder(directory),
      rapier = await loadRapier(
        readFileSync('public/assets/physics/rapier.wasm'),
      )
    // the product as if it listed sim/reads (no pinned product does before H19)
    const listed: typeof product = {
      ...product,
      has: (name =>
        name === ('sim/reads' as never) ||
        product.has(name)) as typeof product.has,
      section: (name =>
        name === ('sim/reads' as never)
          ? READS
          : product.section(name)) as typeof product.section,
    }
    const views = (
      (product.has('view/modules' as never)
        ? product.section('view/modules' as never)
        : []) as readonly { id: string; module: string }[]
    )
      .filter(
        row =>
          row.id === 'nalati.creature-views' || row.id === 'nalati.titan-view',
      )
      .map(row => HASH.exec(row.module)?.[1])
    expect(views).toHaveLength(2)
    armScriptCensus()
    let census: ReturnType<typeof takeScriptCensus>
    const world = await openCellWorld(
      { instance: SLUG },
      {
        shard: product.shardfile,
        product: listed,
        assets: runtimeAssets(product, directory),
        rapier,
      },
      undefined,
      {
        saves: new SaveStore({ local: null, session: null }),
        lone: true,
        wholeSolids: true,
        pageless: true,
      },
    )
    try {
      for (let i = 0; i < 60; i++) world.step([])
    } finally {
      census = takeScriptCensus()
      world.dispose()
    }
    const admitted = (hash: string | undefined): readonly string[] => [
      ...(census.get(hash ?? '') ?? []),
    ]
    expect(views.map(admitted)).toEqual([[], []])
    expect(
      READS.map(row =>
        admitted(
          row.projection['artifact'] === undefined
            ? undefined
            : (row.projection['artifact'] as { hash: string }).hash,
        ),
      ),
    ).toEqual([['project'], ['project']])
  },
)
