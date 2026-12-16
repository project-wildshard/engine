// HOST-AUDIT HA7 (`look/colour-functions`, G5, lane ha7-3): a colour function's home is a `look.materials` graph entry
// with its `lowering` (format `ha7-colour-functions` fills it from the section). On every pinned product with the
// section, the painted ground's colour function read from the lowered material must be the row the section held: the
// same generated program text byte for byte, and the same drawn inputs (the patched fragment shader and program key of a
// painted-terrain material).
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  PAINTED_TERRAIN_COLOUR,
  PAINTED_TERRAIN_COLOUR_GLSL,
} from '@wildshard/engine/render/families/paintedTerrain'
import {
  colourGraphFunction,
  materialColourGraph,
} from '@wildshard/engine/render/graph/colourFunction'
import { shaderPatchProgramKey } from '@wildshard/engine/render/shaderPatches'
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations'
import { MaterialsSchema } from '@wildshard/format/materials'
import {
  MeshLambertMaterial,
  ShaderLib,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three'
import * as v from 'valibot'
import { expect, test } from 'vitest'

import { groundColourFunction } from '../src/client/game/looks/groundColour'
import { builtFolder } from '../src/test/game/builtFolder'

interface PinRow {
  readonly slug: string
}
type Book = Readonly<Record<string, unknown>>
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

/** Every pinned product's colour functions, and its catalogue after the format's `ha7-colour-functions` step. */
function pinned(): readonly {
  readonly slug: string
  readonly book: Book
  readonly materials: v.InferOutput<typeof MaterialsSchema>
}[] {
  const pins = (
    read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }
  ).shards
  const step = FORMAT_MIGRATIONS.find(row => row.id === 'ha7-colour-functions')
  if (step === undefined)
    throw new Error('the pinned format has no ha7-colour-functions step')
  return pins.flatMap(pin => {
    const folder = builtFolder(pin.slug),
      file = join(folder, 'sections/look/colour-functions.json')
    if (!existsSync(file)) return []
    const book = read(file) as Book,
      look = read(join(folder, 'sections/look/look.json'))
    const sections = new Map<string, unknown>([
      ['look/look', look],
      ['look/colour-functions', structuredClone(book)],
    ])
    const shard = {
      index: read(join(folder, 'shard.json')) as Record<string, unknown>,
      sections,
      mounts: new Map<string, unknown>(),
    }
    if (step.repairs?.(shard) !== true)
      throw new Error(`${pin.slug}: ha7-colour-functions repairs nothing`)
    step.apply(shard)
    const materials = (
      sections.get('look/look') as { look: { materials: unknown } }
    ).look.materials
    return [
      { slug: pin.slug, book, materials: v.parse(MaterialsSchema, materials) },
    ]
  })
}

/** A painted-terrain material's colour host (its declaration) with the colour function swapped in: what the GPU gets. */
function drawn(
  id: string,
  row: unknown,
): { readonly fragment: string; readonly key: string } {
  const material = new MeshLambertMaterial()
  materialColourGraph(material, `${id}.colour`, row, true)
  const shader = {
    fragmentShader: `${PAINTED_TERRAIN_COLOUR_GLSL}${ShaderLib.lambert.fragmentShader}`,
    vertexShader: ShaderLib.lambert.vertexShader,
    uniforms: {},
  } as unknown as WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader, {} as WebGLRenderer)
  return {
    fragment: shader.fragmentShader,
    key: shaderPatchProgramKey(material, 'webgl2'),
  }
}

test('a lowered look material is the colour function the section held: same program text and drawn inputs (HA7)', () => {
  const pins = pinned()
  expect(pins.length, 'pins with look/colour-functions').toBeGreaterThan(0)
  for (const { slug, book, materials } of pins) {
    for (const id of Object.keys(book)) {
      const section = groundColourFunction(book, {}, id),
        material = groundColourFunction(undefined, materials, id)
      expect(material.name, `${slug} ${id}`).toBe(PAINTED_TERRAIN_COLOUR)
      expect(colourGraphFunction(material), `${slug} ${id}`).toBe(
        colourGraphFunction(section),
      )
      const before = drawn(id, section),
        after = drawn(id, material)
      expect(before.fragment).toContain(
        colourGraphFunction(section).trimStart(),
      )
      expect(after, `${slug} ${id}`).toEqual(before)
    }
  }
})

test('the section wins over the material; a plain graph or a missing id refuses by name (HA7)', () => {
  const [pin] = pinned()
  if (pin === undefined) throw new Error('no pin with colour functions')
  const [id] = Object.keys(pin.book)
  if (id === undefined) throw new Error('an empty colour book')
  const entry = pin.materials[id]
  if (entry?.family !== 'graph' || !('graph' in entry))
    throw new Error('the step wrote no inline graph')
  expect(
    groundColourFunction(
      pin.book,
      {
        [id]: {
          family: 'graph',
          graph: entry.graph,
          lowering: { locals: [], layout: 'compact' },
        },
      },
      id,
    ),
  ).toEqual(groundColourFunction(pin.book, {}, id))
  expect(() =>
    groundColourFunction(
      undefined,
      { [id]: { family: 'graph', graph: entry.graph } },
      id,
    ),
  ).toThrow(/no lowering/u)
  expect(() => groundColourFunction(undefined, {}, 'nope')).toThrow(
    /Missing ground colour graph nope/u,
  )
})
