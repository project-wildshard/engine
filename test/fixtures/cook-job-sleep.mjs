// Meta FAST-ENGINE-RELEASE FER2c: a cook job that waits as long as its shardfile says, then fails (`fail`) or reports a cook
// with no map (which the worker refuses to publish). Arguments as `runJob` passes them: <tarball> <out> [slug].
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
const [tarball = '', out = '', slug = 'zone'] = process.argv.slice(2);
const bytes = readFileSync(tarball), {sleep = 0, fail = false} = JSON.parse(bytes.toString('utf8'));
await new Promise(resolve => { setTimeout(resolve, sleep); });
if (fail) process.exit(1);
mkdirSync(join(out, 'client'), {recursive: true});
console.log(JSON.stringify({slug, hash: createHash('sha256').update(bytes).digest('hex'), proof: 'unmeasured', check: {pass: true}, header: '', seconds: 0,
  server: {url: '', index: '', wireBytes: 0, files: 0},
  cook: {slug, seconds: 0, manifests: [], loose: [], parts: {count: 0, rawBytes: 0, wireBytes: 0}, server: undefined}}));
