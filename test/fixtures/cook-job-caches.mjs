// Meta FAST-ENGINE-RELEASE FER2b: a cook job that writes one file into each cache folder its environment names and reports
// both, so a test can see that `runJob` hands a named cache to the job and grants it. Arguments as `runJob` passes them.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [tarball = '', out = '', slug = 'sunscar-dunes'] = process.argv.slice(2);
const hash = createHash('sha256').update(readFileSync(tarball)).digest('hex');
const parts = process.env.WILDSHARD_SPAWN_PART_CACHE ?? '', encodes = process.env.COOK_ENCODE_CACHE ?? '';
writeFileSync(join(parts, 'probe.br'), 'part'); writeFileSync(join(encodes, 'probe.ktx2'), 'encode');
mkdirSync(join(out, 'client'), {recursive: true});
console.log(JSON.stringify({slug, hash, proof: 'unmeasured', check: {pass: true}, header: '', seconds: 0, caches: {parts, encodes},
  server: {url: '', index: '', wireBytes: 0, files: 0},
  cook: {slug, seconds: 0, manifests: [], loose: [], parts: {count: 0, rawBytes: 0, wireBytes: 0}, server: undefined}}));
