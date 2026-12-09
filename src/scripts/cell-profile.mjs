// WASM-HOST H21: split a profiled replica's cell worker by where its time goes. Reads a V8 .cpuprofile that
// `mmo-bots.mjs replica --cpu-prof --keep` wrote and the bundle it profiled (rolldown marks each source module with a
// `// <path>` line), and puts every sample in one bucket: guest Wasm, the script host's parts (host-port reads,
// observation fill, batch marshalling, reset copies, the meter), each native host family by its source folder
// (`riding`, `boss`, `population`, ...), physics, the net, GC and the rest. Samples under a guest entry (what the H21
// meter counts) are also split on their own.
//   node src/scripts/cell-profile.mjs <worker.cpuprofile> <bundle cellWorker.mjs> [--from <s>] [--to <s>] [--ticks-per-second <n>]
// --from/--to: seconds from the profile's start (default: all of it). A sample's weight is capped at twice the median
// sampling gap (--cap-us): on a loaded Mac a niced thread is often off its core, and V8 charges the whole gap to whatever
// frame was current, so uncapped weights read the scheduler, not the code.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { from: { type: 'string' }, to: { type: 'string' }, 'ticks-per-second': { type: 'string', default: '60' }, 'cap-us': { type: 'string' } } });
const [profileFile, bundleFile] = positionals;
if (profileFile === undefined || bundleFile === undefined) throw new Error('usage: cell-profile.mjs <worker.cpuprofile> <cellWorker.mjs> [--from s] [--to s]');
/** @type {{ nodes: { id: number, callFrame: { functionName: string, url: string, lineNumber: number }, children?: number[] }[], samples: number[], timeDeltas: number[], startTime: number }} */
const profile = JSON.parse(readFileSync(profileFile, 'utf8'));
/** Bundle line (0-based) → source module path. */
/** @type {[number, string][]} */
const starts = [];
readFileSync(bundleFile, 'utf8').split('\n').forEach((line, at) => { const match = /^\/\/ ((?:src|test|\.\.)\/\S+|\\0\S+)$/u.exec(line); if (match !== null) starts.push([at, match[1].replace(/^(?:\.\.\/)+.*node_modules\//u, 'node_modules/')]); });
/** @param {number} line */
const moduleAt = line => { let low = 0, high = starts.length - 1, found = ''; while (low <= high) { const mid = (low + high) >> 1; if (starts[mid][0] <= line) { found = starts[mid][1]; low = mid + 1; } else high = mid - 1; } return found; };
const bundle = bundleFile.split('/').at(-1) ?? bundleFile;
/** @typedef {{ functionName: string, url: string, lineNumber: number }} Frame */
/** @param {Frame} frame */
const sourceOf = frame => frame.url.endsWith(bundle) ? moduleAt(frame.lineNumber) : frame.url;

/** A guest entry, as the H21 meter wraps it. */
/** @param {string} file @param {string} name */
const entry = (file, name) => (file.endsWith('/script/moduleV2.ts') && /run$/u.test(name)) || (file.endsWith('/script/decisionModuleV2.ts') && /^(?:invoke|rewind)$/u.test(name))
  || (file.endsWith('/script/host.ts') && name === 'runCall') || (file.endsWith('/script/viewLane.ts') && name === 'call');
/** @param {Frame} frame */
function bucket(frame) {
  const name = frame.functionName, url = frame.url, file = sourceOf(frame);
  if (url.startsWith('wasm://')) return url.endsWith('00c8f112') || /rapier/iu.test(name) ? 'physics: rapier wasm' : 'guest wasm';
  if (name === '(garbage collector)') return 'gc';
  if (name === '(idle)' || name === '(program)' || name === '(root)') return name;
  if (name === 'wasm-to-js' || name === 'js-to-wasm') return 'wasm boundary';
  if (file.includes('rapier')) return 'physics: rapier js';
  if (/\/script\/(?:queries|queriesV2)\.ts$/u.test(file) || /ws_list/u.test(name)) return 'script: host-port reads';
  if (/\/script\/(?:observationsV2|observationColumnsV2|inputInboxV2)\.ts$/u.test(file)) return 'script: observation fill';
  if (/\/script\/(?:ownedSimBatchV2|simBatchV2|groupStepV2|groupBankV2|decisionModuleV2)\.ts$/u.test(file) || /scriptWireV2|scriptAbiV1|script-abi-ids/u.test(file)) return 'script: batch marshalling';
  if (/^(?:rewind|snapshot|restore)$/u.test(name) || /\/script\/fixedMemory\.ts$/u.test(file)) return 'script: reset copies';
  if (/\/script\/scriptClock\.ts$/u.test(file)) return 'script: meter';
  if (/\/engine\/script\//u.test(file) || /node_modules\/@wildshard\/format\/.*script/iu.test(file)) return `script host: ${file.split('/').at(-1)}`;
  const game = /^src\/(?:server|shared)\/game\/([^/]+)\//u.exec(file);
  if (game !== null) return `native: ${game[1]}`;
  const engine = /^src\/(?:server|shared)\/engine\/([^/]+)\//u.exec(file);
  if (engine !== null) return `engine: ${engine[1]}`;
  if (file.startsWith('src/server/host/')) return 'cell host';
  if (file.startsWith('src/shared/host/')) return 'shared host';
  if (file.startsWith('node_modules/')) return `lib: ${file.split('/')[1]?.startsWith('@') ? file.split('/').slice(1, 3).join('/') : file.split('/')[1]}`;
  if (file.startsWith('node:') || file === '') return 'node internals';
  return `other: ${file}`;
}

const byId = new Map(profile.nodes.map(node => [node.id, node])), /** @type {Map<number, number>} */ parent = new Map();
for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
/** @type {Map<number, boolean>} */
const scripted = new Map();
/** @param {number} id @returns {boolean} */
const inScript = id => {
  const known = scripted.get(id); if (known !== undefined) return known;
  const node = byId.get(id), up = parent.get(id), value = node !== undefined && (entry(sourceOf(node.callFrame), node.callFrame.functionName) || (up !== undefined && inScript(up)));
  scripted.set(id, value); return value;
};
const from = values.from === undefined ? -Infinity : Number(values.from) * 1e6, to = values.to === undefined ? Infinity : Number(values.to) * 1e6;
/** @type {Map<string, number>} */ const all = new Map(), /** @type {Map<string, number>} */ script = new Map(), /** @type {Map<string, number>} */ leaves = new Map();
const median = [...profile.timeDeltas].sort((a, b) => a - b)[profile.timeDeltas.length >> 1] ?? 0, cap = values['cap-us'] === undefined ? 2 * median : Number(values['cap-us']);
let offCore = 0;
let at = 0, windowUs = 0;
profile.samples.forEach((id, index) => {
  const delta = profile.timeDeltas[index] ?? 0; at += delta;
  if (at < from || at > to) return;
  const weight = Math.min(delta, cap); offCore += delta - weight; windowUs += delta;
  const node = byId.get(id); if (node === undefined) return;
  const key = bucket(node.callFrame); all.set(key, (all.get(key) ?? 0) + weight);
  if (inScript(id)) script.set(key, (script.get(key) ?? 0) + weight);
  const leaf = `${sourceOf(node.callFrame)} ${node.callFrame.functionName}`; leaves.set(leaf, (leaves.get(leaf) ?? 0) + weight);
});
/** The longest unbroken runs of samples inside guest entries: what a high script p99 is made of. */
/** @typedef {{ at: number, us: number, leaves: Map<string, number> }} Run */
/** @type {Run[]} */
const runs = [];
/** @type {Run | null} */
let run = null;
at = 0;
profile.samples.forEach((id, index) => {
  const delta = profile.timeDeltas[index] ?? 0; at += delta;
  if (at < from || at > to) return;
  if (inScript(id)) {
    run ??= { at: Number((at / 1e6).toFixed(2)), us: 0, leaves: new Map() };
    const weight = Math.min(delta, cap); run.us += weight; const node = byId.get(id); const key = node === undefined ? '?' : bucket(node.callFrame) + ' | ' + `${sourceOf(node.callFrame).split('/').at(-1)} ${node.callFrame.functionName}`;
    run.leaves.set(key, (run.leaves.get(key) ?? 0) + weight);
  } else if (run !== null) { runs.push(run); run = null; }
});
const spikes = runs.sort((a, b) => b.us - a.us).slice(0, 12).map(row => ({ at: row.at, ms: Number((row.us / 1000).toFixed(2)),
  leaves: Object.fromEntries([...row.leaves].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([key, us]) => [key, Number((us / 1000).toFixed(2))])) }));
const ticks = windowUs / 1e6 * Number(values['ticks-per-second']);
/** @param {Map<string, number>} map @param {number} top */
const table = (map, top) => Object.fromEntries([...map].sort((a, b) => b[1] - a[1]).slice(0, top).map(([key, us]) => [key, Number((us / 1000 / ticks).toFixed(3))]));
console.log(JSON.stringify({ windowSeconds: Number((windowUs / 1e6).toFixed(1)), ticks: Math.round(ticks), capUs: cap, offCoreSeconds: Number((offCore / 1e6).toFixed(1)), msPerTick: { all: table(all, 40), script: table(script, 25), leaves: table(leaves, 40) }, spikes }, null, 1));
