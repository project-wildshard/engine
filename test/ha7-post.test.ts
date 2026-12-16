// HOST-AUDIT HA7 (`look/post.json`, G5 and G27, lane ha7-4): a post-graph look's home is `look/look`: a lowered
// `look.post` graph pass, `look.style.chain` bloom and graph rows, and `look.painted` (format `ha7-post` fills them from
// the named file). On every pinned product with the file, the row the rows join into must be the row the file held:
// the same generated shader text byte for byte, the same drawn inputs (the admitted row `postGraphLook` builds from),
// the declared post naming the rows, and the same trail rows for the `mounts` trample.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's files.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { GrassPresentationSchema } from '@wildshard/format/fieldPresentation'
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations'
import { parsePostGraphDocument } from '@wildshard/format/postGraphDocument'
import { postLookOf } from '@wildshard/format/postLowering'
import * as v from 'valibot'
import { expect, test } from 'vitest'

import { compileClassicGraph } from '../src/client/engine/render/graph/glslMaterial'
import {
  LOOK_ROWS,
  declaredPost,
} from '../src/client/game/shardfile/declaredRender'
import { builtFolder } from '../src/test/game/builtFolder'

interface PinRow {
  readonly slug: string
}
type Json = Record<string, unknown>
const FILE = 'look/post.json'
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

/** Every pinned product's look/post.json row, and its look after the format's `ha7-post` step. */
function pinned(): readonly {
  readonly slug: string
  readonly file: Json
  readonly look: Json
}[] {
  const pins = (
    read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }
  ).shards
  const step = FORMAT_MIGRATIONS.find(row => row.id === 'ha7-post')
  const style = FORMAT_MIGRATIONS.find(row => row.id === 'ha7-look-style')
  if (step === undefined)
    throw new Error('the pinned format has no ha7-post step')
  return pins.flatMap(pin => {
    const folder = builtFolder(pin.slug)
    const index = read(join(folder, 'shard.json')) as {
      files?: readonly { name: string; hash: string }[]
    }
    const row = index.files?.find(one => one.name === FILE)
    if (row === undefined) return []
    const file = read(join(folder, 'blobs/json', `${row.hash}.json`)) as Json
    const plan = join(folder, 'sections/client/plan.json')
    const sections = new Map<string, unknown>([
      ['look/look', read(join(folder, 'sections/look/look.json'))],
      ...(existsSync(plan) ? [['client/plan', read(plan)] as const] : []),
    ])
    const shard = {
      index: index as Json,
      sections,
      mounts: new Map<string, unknown>(),
      named: new Map<string, unknown>([[FILE, structuredClone(file)]]),
    }
    // the chain's order: a pin from before HA7's style gets it from `ha7-look-style` first
    if (style?.repairs?.(shard) === true) style.apply(shard)
    if (step.repairs?.(shard) !== true)
      throw new Error(`${pin.slug}: ha7-post repairs nothing`)
    step.apply(shard)
    const look = (sections.get('look/look') as { look: Json }).look
    return [{ slug: pin.slug, file, look }]
  })
}

/** Each program's generated shader text and uniform names, by pass and program. */
function shaders(row: unknown): Record<string, unknown> {
  const passes = parsePostGraphDocument(row).passes
  return Object.fromEntries(
    Object.entries(passes).flatMap(([pass, body]) =>
      Object.entries(body.programs).map(([name, program]) => {
        const { material } = compileClassicGraph(program.graph, {
          declaredBudget: true,
        })
        return [
          `${pass}.${name}`,
          {
            vertex: material.vertexShader,
            fragment: material.fragmentShader,
            uniforms: Object.keys(material.uniforms).sort(),
          },
        ]
      }),
    ),
  )
}

/** The trample's read: the painted grass view's player radius and trail (declaredTrailStep.ts, HA17). */
function trail(painted: unknown): unknown {
  const rows = (painted as { grass?: { rows?: unknown } } | undefined)?.grass
    ?.rows
  const { view } = v.parse(GrassPresentationSchema, rows)
  return {
    radius: view.playerRadius,
    strength: view.trail.strength,
    speedLimit: view.trail.speedLimit,
  }
}

test('the look rows are the post-graph look the file held: same shader text and drawn inputs (HA7)', () => {
  const pins = pinned()
  expect(pins.length, 'pins with look/post.json').toBeGreaterThan(0)
  for (const { slug, file, look } of pins) {
    const joined = postLookOf(look)
    expect(joined, slug).toEqual(file)
    expect(parsePostGraphDocument(joined), slug).toEqual(
      parsePostGraphDocument(file),
    )
    const text = shaders(file)
    expect(Object.keys(text).length, slug).toBeGreaterThan(0)
    expect(shaders(joined), slug).toEqual(text)
  }
})

test('the declared post names the look rows when present, else the manifest file (HA7)', () => {
  for (const { slug, look } of pinned()) {
    const binding = {
      bindings: { render: { platform: 'post', file: FILE, field: [] } },
    }
    const source = (row: Json): Parameters<typeof declaredPost>[0] =>
      ({ manifest: binding, look: row }) as unknown as Parameters<
        typeof declaredPost
      >[0]
    expect(declaredPost(source(look)), slug).toBe(LOOK_ROWS)
    const bare = { ...look, post: [], painted: undefined }
    expect(declaredPost(source(bare)), slug).toEqual({ file: FILE, field: [] })
  }
})

test('the trample reads the same trail from the look rows (HA7, HA17 mounts)', () => {
  for (const { slug, file, look } of pinned()) {
    expect(trail(look['painted']), slug).toEqual(trail(file['painted']))
  }
})
