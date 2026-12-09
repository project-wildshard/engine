#!/usr/bin/env node
// The build and the page use the same catalogue, edge reader and certifier.
// The retained native lattice rows ship, and each slug's declared edge source (what the page's reader returns for it), so
// a grid entry reads no product for its edges; placement, meshes and colliders stay generated normally.
// Output: {"plans": [[key, rows]...], "edges": [[slug, source]...]}.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { GridAssembly } from '../shared/game/grid/assembly.ts';
import { installCatalogue } from '../shared/game/grid/catalogueSlot.ts';
import { loadGridEdgeProfiles } from '../shared/game/grid/edgeProfiles.ts';
import { readGridEdges } from '../client/game/grid/edgeSources.ts';
import { readGridFolderEdges } from '../client/game/grid/folders.ts';
import { findShard } from '../client/game/shard/registry.ts';
import { platformInputs } from '../shared/game/grid/platformInputs.ts';
import { generatePlatform, platformShapeKeys } from '../shared/engine/sim/strips.ts';
import { platformGeometrySource } from '../shared/game/grid/compiledStrips.ts';
import { writeGridCollision } from '../cook/game/gridCollision.ts';
import { gridStripOverRoom, gridStripSetBudget, writeGridStripBlocks } from '../cook/game/gridStripPages.ts';
import { readFileSync, writeFileSync } from 'node:fs';

const root = process.cwd(), outputRoot = resolve(process.argv[2] ?? root), base = 'https://build.invalid/';
// Native worker proofs consume only the plain-grid collider files. The normal
// build still prepares every mode and all client strip pages below.
const collisionOnly = process.argv[3] === '--collision-only';
// A deploy that names its catalogue (`bakeCatalogue`) gets seams for that grid, or the page's catalogue and its seams differ.
if (process.env.WILDSHARD_CATALOGUE !== undefined) installCatalogue(JSON.parse(await readFile(process.env.WILDSHARD_CATALOGUE, 'utf8')));
/** @param {string} path */
const pinnedFile = async path => {
  const url = new URL(path, base), product = url.pathname.startsWith('/shardfiles/');
  const relative = decodeURIComponent(url.pathname.slice(product ? '/shardfiles/'.length : 1));
  const folder = resolve(root, product ? 'out' : 'public'), file = resolve(folder, relative);
  if (!file.startsWith(`${folder}/`)) throw new Error('Grid bake path escapes its root');
  try { return new Response(new Uint8Array(await readFile(file))); }
  catch (error) { if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return new Response(null, { status: 404 }); throw error; }
};
// Fix preview PV6: with a zone table (`WS_ZONE_TABLE`, PV2) the road reads each zone's edge data from the cook, through its index
// (`WS_COOKED_ORIGIN`, default cooked.wildshard.io, or a `file:` folder laid out like it), never an installed pin or its registry.
const zoneTable = process.env.WS_ZONE_TABLE;
const cooked = zoneTable === undefined || zoneTable === '' ? undefined : await (async () => {
  const { readZoneTable } = await import('../shared/game/grid/zoneTable.ts');
  const { cookedReader } = await import('./cooked-reads.mjs');
  const reader = await cookedReader(readZoneTable(JSON.parse(await readFile(zoneTable, 'utf8'))), process.env.WS_COOKED_ORIGIN ? { origin: process.env.WS_COOKED_ORIGIN } : {});
  console.error(`[grid bake] zones from the cook: ${reader.zones} indexes, ${reader.objects} objects`);
  return reader;
})();
/** A page path's bytes: a cooked zone's object first, then the engine's own `public/` (never `out/` when the zones come from the cook).
 * @param {string} path */
const fetchFile = async path => {
  if (cooked === undefined) return pinnedFile(path);
  const answer = await cooked.fetchFile(path);
  return answer.status !== 404 || new URL(path, base).pathname.startsWith('/shardfiles/') ? answer : pinnedFile(path);
};
/** The zone's `shard.json` page path: the cook's header, or the installed pin's descriptor. @param {string} slug */
const descriptorOf = slug => cooked === undefined ? findShard(slug)?.shardfile : cooked.header(slug);
const plans = new Map(), seen = new Map(), products = new Map(), sources = new Map(), entryModes = new Map();
/** ZE4: each source's whole road, baked once as shared blocks. @type {import('../cook/game/gridStripPages.ts').GridStripSource[]} */
const compiled = [];
let reach = 0;
const modes = collisionOnly ? [false] : [false, true];
// the key's third place is retired and stays 0 (HOST-AUDIT HA3; menu.ts `gridModeKey`)
for (const developer of modes) for (const devserver of modes) {
  const assembly = new GridAssembly({ developer, devserver });
  const key = JSON.stringify(assembly.cells);
  const mode = `${Number(developer)}${Number(devserver)}0`;
  const previous = seen.get(key);
  if (previous !== undefined) { entryModes.set(mode, previous); continue; }
  const empty = assembly.emptyNeighbour.edge;
  const edges = await loadGridEdgeProfiles(assembly.cells, async cell => {
    try {
      const source = await readGridEdges(cell, { fetch: fetchFile, edges: slug => {
        const descriptor = descriptorOf(slug);
        if (descriptor === undefined) return null;
        let pending = products.get(slug);
        if (pending === undefined) {
          const url = new URL(descriptor, base).href;
          pending = readGridFolderEdges(url, slug, { base, offline: false, fetch: fetchFile,
            hash: bytes => Promise.resolve(createHash('sha256').update(bytes).digest('hex')) });
          products.set(slug, pending);
        }
        return pending;
      } });
      // only a JSON-exact declared source ships (a failed read keeps the page's own read)
      const wire = JSON.stringify(source);
      if (source.kind === 'declared' && isDeepStrictEqual(JSON.parse(wire), source)) sources.set(cell.slug, source);
      return source;
    } catch (error) {
      // Partial --shard builds retain the page's existing exact-input runtime fallback.
      console.error(`[grid bake] ${cell.instance}: ${String(error)}`);
      const closed = { entryWidth: 0 };
      return { kind: 'declared', profiles: { north: empty, east: empty, south: empty, west: empty },
        observations: { north: closed, east: closed, south: closed, west: closed } };
    }
  });
  const input = platformInputs(assembly, edges);
  let cells = input.cells, strips;
  try { strips = generatePlatform(cells, input.empty, plans); }
  catch (error) { console.error(`[grid bake] road-level fallback: ${String(error)}`); cells = input.flat; strips = generatePlatform(cells, input.empty, plans); }
  const source = await platformGeometrySource(cells, input.empty);
  reach = 1.5 * assembly.pitch + 1; // the session's ring (session.ts): what a home builds before control
  seen.set(key, source); entryModes.set(mode, source);
  // C2: the worker's road is the page's, from the catalogue a plain visit reads.
  if (mode === '000') writeGridCollision(outputRoot, source, strips);
  if (collisionOnly) continue;
  compiled.push({ source, pitch: assembly.pitch, strips, keys: platformShapeKeys(cells, input.empty), homes: assembly.cells.map(cell => ({ instance: cell.instance, slug: cell.slug, origin: cell.origin })) });
}
// Edge reads complete concurrently. Their completion order must not change the
// content URL (and every importing chunk) when all certified values are equal.
/** @template T @param {ReadonlyMap<string,T>} rows */
const ordered = rows => [...rows].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const output = JSON.stringify({ plans: ordered(plans), edges: ordered(sources) });
if (!collisionOnly) {
  const set = gridStripSetBudget(JSON.parse(readFileSync(resolve(root, 'budgets/grid-strip-room.json'), 'utf8')), compiled);
  // A grid that never ships (the shared staging snapshot, a Ring build's stand-in cells) reports; shipping builds keep the limit.
  const report = gridStripOverRoom(process.env) === 'report' ? console.warn : undefined;
  const pages = writeGridStripBlocks(outputRoot, createHash('sha256').update(output).digest('hex'), compiled, reach, set, report);
  // Addressing only: all original strip bytes and hashes stay in writeGridStripBlocks.
  // The title can request a home's exact initial blocks.
  writeFileSync(resolve(outputRoot, 'out/.app/grid-strip-entry-modes.json'), JSON.stringify(Object.fromEntries(entryModes)));
  for (const row of pages.rows) console.error(`[grid strip wire] ${row.home} source=${row.source.slice(0, 8)} added=${row.added} set=${String(row.set)} ${row.included ? 'compiled' : 'native'}${row.outer ? '+outer' : ''}`);
}
process.stdout.write(output);
