// Meta CACHE-FRIENDLY-COOK-BUCKET CK8 (opus-cachekey, 2026-11-29). cooked.wildshard.io answered `cf-cache-status: DYNAMIC` for
// every part and index: PACKS-CDN's cache and Brotli rules were made for the old packs domain and never copied when the cook moved
// to its own bucket (PV25). This holds the rules cooked.wildshard.io needs, as data, and applies them to the wildshard.io zone's
// rulesets by `ref`, so a run is idempotent. The header rules (CORP, timing, clear-cache.json) are PV25's and already live.
// CLI: node --import ./src/scripts/bake-loader.mjs src/scripts/cooked-cdn.mjs            dry run: prints what --run would add or change (needs CLOUDFLARE_API_TOKEN)
//      node src/scripts/cooked-cdn.mjs --print      the rules as JSON, no token
//      node src/scripts/cooked-cdn.mjs --run        applies them (token with Zone: Cache Rules and Config Rules edit)
//      node src/scripts/cooked-cdn.mjs --check      HTTP only: an index, a part and a common/ file HIT on a repeat GET,
//                                                   the part stays Brotli, clear-cache.json stays no-store. Daily in cooked-cdn.yml.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {agentHeaders} from './agent-marker.mjs';
import {RELEASES_ORIGIN, zoneTableOf} from './page-release/zone-table.mjs';

export const HOST = 'cooked.wildshard.io';
const ZONE = 'wildshard.io';
const host = `http.host eq "${HOST}"`;

/** The rules by phase. `ref` is the identity a run matches on. */
export const RULES = {
  http_request_cache_settings: [
    {ref: 'cooked_cdn_default', description: 'cooked CDN: cache every object, TTLs from its own Cache-Control, a 404 never stored (CK8)',
      expression: `(${host} and http.request.uri.path ne "/clear-cache.json")`, action: 'set_cache_settings',
      action_parameters: {cache: true, browser_ttl: {mode: 'respect_origin'}, edge_ttl: {mode: 'respect_origin', status_code_ttl: [{status_code: 404, value: -1}]}}},
    {ref: 'cooked_cdn_parts', description: 'cooked CDN: content-addressed parts, one year at the edge (CK8)',
      expression: `(${host} and ends_with(http.request.uri.path, ".pack.br"))`, action: 'set_cache_settings',
      action_parameters: {cache: true, browser_ttl: {mode: 'respect_origin'}, edge_ttl: {mode: 'override_origin', default: 31536000, status_code_ttl: [{status_code: 404, value: -1}]}}},
  ],
  http_response_compression: [
    {ref: 'cooked_cdn_brotli', description: 'cooked CDN: keep stored Brotli parts Brotli on the wire (CK8)',
      expression: `(${host})`, action: 'compress_response', action_parameters: {algorithms: [{name: 'brotli'}, {name: 'gzip'}, {name: 'none'}]}},
  ],
};

const FIELDS = /** @type {const} */ (['description', 'expression', 'action', 'action_parameters']);
const same = (/** @type {Record<string, unknown>} */ a, /** @type {Record<string, unknown>} */ b) =>
  FIELDS.every(field => JSON.stringify(sorted(a[field])) === JSON.stringify(sorted(b[field])));
/** @param {unknown} value @returns {unknown} */
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(/** @type {Record<string, unknown>} */ (value)[key])]));
}

/** What a run does, given each phase's live rules. @param {Record<string, readonly Record<string, unknown>[]>} live */
export function planRules(live) {
  /** @type {{phase: string, op: 'add' | 'update', ref: string, id?: string}[]} */
  const steps = [];
  for (const [phase, rules] of Object.entries(RULES)) {
    for (const rule of rules) {
      const held = (live[phase] ?? []).find(row => row.ref === rule.ref);
      if (held === undefined) steps.push({phase, op: 'add', ref: rule.ref});
      else if (!same(held, rule) || held.enabled === false) steps.push({phase, op: 'update', ref: rule.ref, id: String(held.id)});
    }
  }
  return steps;
}

async function api(/** @type {string} */ token, /** @type {string} */ method, /** @type {string} */ path, /** @type {unknown} */ body) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {method, headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  const json = /** @type {{success: boolean, errors: unknown[], result: any}} */ (await response.json());
  if (!json.success) throw new Error(`Cloudflare ${method} ${path} answered ${response.status}: ${JSON.stringify(json.errors)}`);
  return json.result;
}

async function rulesets(/** @type {boolean} */ run) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('cooked-cdn: set CLOUDFLARE_API_TOKEN (Zone: Cache Rules and Config Rules edit on wildshard.io), or --print the rules');
  const [zone] = await api(token, 'GET', `/zones?name=${ZONE}`);
  /** @type {Record<string, {id: string, rules: Record<string, unknown>[]}>} */
  const sets = {};
  for (const phase of Object.keys(RULES)) sets[phase] = await api(token, 'GET', `/zones/${zone.id}/rulesets/phases/${phase}/entrypoint`);
  const steps = planRules(Object.fromEntries(Object.entries(sets).map(([phase, set]) => [phase, set.rules ?? []])));
  for (const step of steps) {
    console.log(`${run ? '' : 'would '}${step.op} ${step.phase} ${step.ref}`);
    if (!run) continue;
    const rule = {...(RULES[/** @type {keyof typeof RULES} */ (step.phase)].find(row => row.ref === step.ref)), enabled: true};
    const base = `/zones/${zone.id}/rulesets/${sets[step.phase]?.id}/rules`;
    await (step.op === 'add' ? api(token, 'POST', base, rule) : api(token, 'PATCH', `${base}/${step.id}`, rule));
  }
  console.log(`cooked-cdn: ${steps.length} change(s)${steps.length === 0 ? ', live matches' : run ? ' applied' : '; --run applies'}`);
}

/** One GET; the status, the headers --check reads, and the body's hash. @param {string} key */
async function get(key) {
  const response = await fetch(`https://${HOST}/${key}`, {headers: {...agentHeaders(), 'accept-encoding': 'br, gzip'}});
  const body = new Uint8Array(await response.arrayBuffer());
  return {status: response.status, cache: response.headers.get('cf-cache-status') ?? '', control: response.headers.get('cache-control') ?? '',
    encoding: response.headers.get('content-encoding') ?? '', hash: createHash('sha256').update(body).digest('hex'), body};
}

/** A key held at the edge answers HIT by its third GET at the latest, with the same bytes every time. @param {string} key */
async function hits(key) {
  const first = await get(key);
  if (first.status !== 200) return {key, ok: false, why: `status ${first.status}`, first};
  for (let at = 0; at < 2; at++) {
    const again = await get(key);
    if (again.hash !== first.hash) return {key, ok: false, why: 'bytes differ between GETs', first};
    if (again.cache === 'HIT') return {key, ok: true, why: 'HIT', first, again};
    if (again.cache === 'DYNAMIC') return {key, ok: false, why: 'DYNAMIC: not cacheable at the edge', first};
  }
  return {key, ok: false, why: `no HIT (${first.cache})`, first};
}

/** The first zone the live production release serves, read the way a page reads it (`releases.wildshard.io/production.json`). */
async function liveIndex() {
  const response = await fetch(`${RELEASES_ORIGIN}production.json`, {headers: agentHeaders()});
  if (!response.ok) throw new Error(`cooked-cdn --check: production.json answered ${response.status}`);
  const signed = /** @type {{body: string}} */ (await response.json());
  const [zone] = zoneTableOf(JSON.parse(signed.body), null).zones;
  if (zone === undefined) throw new Error('cooked-cdn --check: production serves no zone');
  const read = await get(zone.index);
  if (read.status !== 200) throw new Error(`cooked-cdn --check: ${zone.index} answered ${read.status}`);
  return {key: zone.index, index: JSON.parse(new TextDecoder().decode(read.body))};
}

async function check() {
  const {key, index} = await liveIndex(), objects = /** @type {Record<string, string>} */ (index.objects ?? {});
  const part = Object.values(objects).find(value => value.endsWith('.pack.br')), common = Object.values(objects).find(value => /\/common\/[a-f0-9]{64}\./u.test(value));
  const rows = [];
  for (const target of [key, part, common]) if (target !== undefined) rows.push(await hits(target));
  const failures = rows.filter(row => !row.ok).map(row => `${row.key}: ${row.why}`);
  const partRow = rows.find(row => row.key === part);
  if (partRow !== undefined && partRow.first.encoding !== 'br') failures.push(`${part}: content-encoding ${partRow.first.encoding || 'none'}, not br`);
  // FER2c (v0.1.108): the index is replaced when a newer validator re-judges it, so only its files are immutable.
  for (const row of rows) if (row.key === key ? row.first.control.includes('immutable') : !row.first.control.includes('immutable')) failures.push(`${row.key}: cache-control ${row.first.control}`);
  const clear = await get('clear-cache.json');
  if (!clear.control.includes('no-store') || clear.cache === 'HIT') failures.push(`clear-cache.json: ${clear.control}, ${clear.cache}`);
  for (const row of rows) console.log(`${row.ok ? 'ok  ' : 'FAIL'} ${row.why.padEnd(5)} ${row.first.encoding.padEnd(4)} ${row.key}`);
  console.log(`${clear.control.includes('no-store') ? 'ok  ' : 'FAIL'} ${clear.control} clear-cache.json`);
  if (part === undefined || common === undefined) failures.push(`index ${key} names no ${part === undefined ? 'part' : 'common/ file'}`);
  if (failures.length > 0) throw new Error(`cooked-cdn --check failed:\n${failures.join('\n')}`);
  console.log('cooked-cdn --check: the edge holds cooked files');
}

async function main() {
  const {values} = parseArgs({options: {run: {type: 'boolean', default: false}, check: {type: 'boolean', default: false}, print: {type: 'boolean', default: false}}});
  if (values.print) console.log(JSON.stringify(RULES, null, 2));
  else if (values.check) await check();
  else await rulesets(values.run);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
