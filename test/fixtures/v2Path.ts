/** WASM-HOST H2c: v2 fuel regions priced at their longest path, with split regions where a call may skip a big arm:
 *  shard-format `src/format/script-fuel-path-v2.ts` line for line, for the readings and tests, until engine takes that
 *  format at the cutover (W16); then they import it and this file goes. */
import type { V2Instruction } from '@wildshard/format/scriptModuleV2';
import type { V2Costs } from './v2Count';

const EXIT = -1
interface Region {
  readonly start: number
  readonly close: number
  readonly loop: boolean
}
interface Shape {
  readonly next: readonly (readonly number[])[]
  readonly closes: readonly number[]
  readonly loops: readonly Region[]
  readonly weight: readonly number[]
}
/** WASM-HOST H2c: the smallest own longest path a split region needs, by lane. A split's charge runs on every call that
 * enters it; views loop over many small arms per frame, sims and projections over few big ones (engine
 * `wasm-fuel-ratio --costs=path`, meta support/wasm-host/H2C-RATIOS-2026-12-06.md). */
export const V2_SPLIT_FLOORS: Readonly<{
  sim: number
  project: number
  view: number
}> = Object.freeze({ sim: 512, project: 512, view: 128 })

/** Each instruction's successors (EXIT for a return, `unreachable`, a branch to a loop or to the body's own label), the
 * close of each instruction's structural level, the loop bodies, and each instruction's price. */
function shape(
  code: readonly V2Instruction[],
  constantCalls: ReadonlyMap<number, number>,
): Shape {
  const ends = new Map<number, number>(),
    arms = new Map<number, number>(),
    open: number[] = []
  for (let i = 0; i < code.length; i++) {
    const op = code[i]?.op
    if (op === 0x02 || op === 0x03 || op === 0x04) open.push(i)
    else if (op === 0x05) {
      const at = open.at(-1)
      if (at !== undefined) arms.set(at, i)
    } else if (op === 0x0b) {
      const at = open.pop()
      if (at !== undefined) ends.set(at, i)
    }
  }
  const end = (at: number): number => ends.get(at) ?? code.length - 1
  const next: number[][] = [],
    labels: number[] = [],
    closes: number[] = []
  const target = (depth: number): number => {
    const at = labels[labels.length - 1 - depth]
    return at === undefined || code[at]?.op === 0x03 ? EXIT : end(at) + 1
  }
  for (let i = 0; i < code.length; i++) {
    const top = labels.at(-1),
      arm = top === undefined ? undefined : arms.get(top)
    closes.push(
      top === undefined
        ? code.length - 1
        : arm !== undefined && i <= arm
          ? arm
          : end(top),
    )
    const value = code[i],
      op = value?.op
    if (op === 0x0c) next.push([target(value?.args[0] ?? 0)])
    else if (op === 0x0d) next.push([i + 1, target(value?.args[0] ?? 0)])
    else if (op === 0x0e) next.push((value?.args ?? []).map(target))
    else if (op === 0x0f || op === 0x00) next.push([EXIT])
    else if (op === 0x04) next.push([i + 1, (arms.get(i) ?? end(i)) + 1])
    else if (op === 0x05) next.push([end(top ?? -1) + 1])
    else next.push([i + 1])
    if (op === 0x02 || op === 0x03 || op === 0x04) labels.push(i)
    else if (op === 0x0b) labels.pop()
  }
  const loops = [...ends]
    .filter(([at]) => code[at]?.op === 0x03)
    .map(([at, last]) => ({ start: at + 1, close: last, loop: true }))
  const weight = code.map(
    value =>
      1 +
      (value.op === 0x10 ? (constantCalls.get(value.args[0] ?? -1) ?? 0) : 0),
  )
  return { next, closes, loops, weight }
}
/** The longest path through `region` from its start, each region in `inner` nested in it charged on its own: the path
 * steps over such a region to wherever it can leave to (a loop's own op still counts here). */
function longestOf(s: Shape, region: Region, inner: readonly Region[]): number {
  const nested = inner.filter(
    row =>
      row !== region && row.start >= region.start && row.close <= region.close,
  )
  const children = nested.filter(
    row =>
      !nested.some(
        other =>
          other !== row && other.start <= row.start && other.close >= row.close,
      ),
  )
  const entry = new Map<number, Region>(),
    inside = new Set<number>()
  for (const child of children) {
    entry.set(child.loop ? child.start - 1 : child.start, child)
    for (let at = child.start; at <= child.close; at++) inside.add(at)
  }
  const longest = new Map<number, number>()
  for (let at = region.close; at >= region.start; at--) {
    const child = entry.get(at)
    if (child === undefined && inside.has(at)) continue
    let after: readonly number[] = s.next[at] ?? [EXIT],
      weight = s.weight[at] ?? 1
    if (child !== undefined) {
      const out = new Set<number>()
      for (let j = child.start; j <= child.close; j++)
        for (const to of s.next[j] ?? [])
          if (to < child.start || to > child.close) out.add(to)
      after = [...out]
      if (!child.loop) weight = 0
    }
    let best = 0
    for (const to of after)
      if (to >= region.start && to <= region.close)
        best = Math.max(best, longest.get(to) ?? 0)
    longest.set(at, weight + best)
  }
  return longest.get(region.start) ?? 0
}
/** WASM-HOST H2c: where a charge may also stand. Each point is entered only from just before it (an `if` arm, an
 * `else` arm, the fall-through of a `br_if`, the join after an `end`, where every branch to that label lands), and its
 * region runs to the close of its level. */
export function v2SplitPoints(
  code: readonly V2Instruction[],
): ReadonlySet<number> {
  const points = new Set<number>()
  for (let i = 0; i + 1 < code.length; i++) {
    const op = code[i]?.op
    if (op === 0x04 || op === 0x05 || op === 0x0d || op === 0x0b)
      points.add(i + 1)
  }
  return points
}
/** WASM-HOST H2c: the split points a compiler charges, innermost first: each whose own longest path, past the splits
 * already charged inside it and its loops, is `floor` or more (`V2_SPLIT_FLOORS` by lane). */
export function v2SplitStarts(
  code: readonly V2Instruction[],
  constantCalls: ReadonlyMap<number, number>,
  floor: number,
): ReadonlySet<number> {
  const s = shape(code, constantCalls),
    chosen: Region[] = []
  for (const at of [...v2SplitPoints(code)].reverse()) {
    const region = {
      start: at,
      close: s.closes[at] ?? code.length - 1,
      loop: false,
    }
    if (longestOf(s, region, [...s.loops, ...chosen]) >= floor)
      chosen.push(region)
  }
  return new Set(chosen.map(region => region.start))
}
/** WASM-HOST H2c: each region (the body, each loop body, each split in `splits`) priced at its longest path, not every
 * instruction it holds. A call that takes one `if` arm, one `br_table` case or an early exit runs no more than that
 * path, so a charge of this price covers every instruction run; an if/else or a switch pays for its longest arm, and a
 * split arm a call skips is not paid at all (H2b read up to 14x over-billing). Edges: fall-through, `if` to its arm or
 * past it, `else` past its `end`, a branch to past its block's `end`, and from a nested loop or split to wherever it
 * can leave to. A return, `unreachable`, a branch to a loop (the loop charges again) or past the region ends a path. */
export function v2PathCosts(
  code: readonly V2Instruction[],
  constantCalls: ReadonlyMap<number, number> = new Map(),
  splits: ReadonlySet<number> = new Set(),
): ReadonlyMap<number, number> {
  const points = v2SplitPoints(code)
  if ([...splits].some(at => !points.has(at)))
    throw new Error('V2 split outside a split point')
  const s = shape(code, constantCalls)
  const regions: Region[] = [
    { start: 0, close: code.length - 1, loop: true },
    ...s.loops,
    ...[...splits].map(at => ({
      start: at,
      close: s.closes[at] ?? code.length - 1,
      loop: false,
    })),
  ]
  return new Map(
    regions.map(region => [region.start, longestOf(s, region, regions)]),
  )
}

/** The prices a module of `lane` carries once sharddev compiles with H2c: its longest paths and its lane's splits. */
export function v2LaneCosts(lane: keyof typeof V2_SPLIT_FLOORS): V2Costs {
  return (code, constantCalls) => v2PathCosts(code, constantCalls, v2SplitStarts(code, constantCalls, V2_SPLIT_FLOORS[lane]));
}
