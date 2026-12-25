// oxlint-disable-next-line import/no-nodejs-modules -- The real helpers, on a made-up /etc.
import { spawnSync } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- Test keys only; the release key is never on a test box.
import { generateKeyPairSync, sign } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- A made-up /etc in the checkout's tmp/.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import { join, resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';

// MMO-SERVER-PLAN MS3.5 (J266): the agents' account, its allowlist and its two helpers. Neither helper honours its test
// switch as root, so these run as the developer; the box never sees them.
const CONFIG = resolve('src/scripts/vps/wildshard-config'), APPLY = resolve('src/scripts/vps/wildshard-apply.mjs');
const harden = readFileSync('src/scripts/vps/harden-apply.sh', 'utf8');
const made: string[] = [];
afterEach(() => { for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true }); });
function scratch(): string {
  mkdirSync('tmp/vps-agent', { recursive: true });
  const top = mkdtempSync(resolve('tmp/vps-agent/run-')); made.push(top);
  return top;
}

/** A made-up /etc/wildshard with a staging and a production env, secrets included. */
function etc(): string {
  const root = scratch(); mkdirSync(join(root, 'etc/wildshard'), { recursive: true });
  for (const channel of ['production', 'staging']) {
    writeFileSync(join(root, `etc/wildshard/${channel}.env`), `# E7.2\nRELEASE_URL=https://example.invalid/${channel}.json\nSEAT_SECRET=planted-${channel}-secret\nHOST=127.0.0.1\nWORLD_CELLS=driftwood-isle\nWORLD_WORKERS=2\nWORLD_SEATS=16\n`);
  }
  return root;
}
function config(root: string, ...args: string[]) {
  return configWith(root, {}, ...args);
}
function configWith(root: string, env: Readonly<Record<string, string>>, ...args: string[]) {
  const run = spawnSync('python3', [CONFIG, ...args], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', WILDSHARD_CONFIG_TEST_ROOT: root, WILDSHARD_CONFIG_TEST_RUNNING: '1', ...env } });
  return { status: run.status, out: run.stdout + run.stderr };
}
const read = (root: string, name: string) => readFileSync(join(root, 'etc/wildshard', name), 'utf8');

test('wildshard-config refuses a secret, a trust root, an unknown key, a bad value and an unflagged production change', () => {
  const root = etc();
  for (const [args, why] of [
    [['set', 'staging', 'SEAT_SECRET', 'x'], 'SEAT_SECRET is not a setting an agent may change'],
    [['set', 'staging', 'RELEASE_URL', 'https://evil.example/r.json'], 'RELEASE_URL is not a setting'],
    [['set', 'staging', 'ALLOWED_ORIGINS', '*'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'ALLOWED_ORIGINS', 'https://staging.wildshard.io,https://wildshard-singleplayer.vercel.app'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'ALLOWED_ORIGINS', 'https://play.wildshard.io'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'ALLOWED_ORIGINS', 'https://staging.wildshard.io,https://staging.wildshard.io'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'ALLOWED_ORIGINS', 'https://staging.wildshard.io https://play.wildshard.io'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'ALLOWED_ORIGINS', 'https://staging.wildshard.io\nSEAT_SECRET=x'], 'ALLOWED_ORIGINS must be'],
    [['set', 'staging', 'TRUST_PROXY', 'none'], 'TRUST_PROXY is not a setting'],
    [['set', 'staging', 'NODE_OPTIONS', '--require=/tmp/x'], 'NODE_OPTIONS is not a setting'],
    [['set', 'staging', 'WORLD_WORKERS', '5'], 'WORLD_WORKERS must be'],
    [['set', 'staging', 'WORLD_WORKERS', 'two'], 'WORLD_WORKERS must be'],
    [['set', 'staging', 'WORLD_SEATS', '0'], 'WORLD_SEATS must be'],
    [['set', 'staging', 'WORLD_CELLS', 'driftwood-isle\nSEAT_SECRET=x'], 'WORLD_CELLS must be'],
    [['set', 'staging', 'WORLD_CELLS', 'a,a'], 'WORLD_CELLS must be'],
    [['set', 'staging', 'WORLD_CELLS', 'driftwood isle'], 'WORLD_CELLS must be'],
    [['set', 'production', 'WORLD_CELLS', 'grid'], 'a production change needs --production'],
    [['set', 'preview', 'WORLD_CELLS', 'grid'], 'the channel is production or staging'],
    [['set', '../etc', 'WORLD_CELLS', 'grid'], 'the channel is production or staging'],
  ] as const) {
    const run = config(root, ...args);
    expect(run.status, args.join(' ')).toBe(1);
    expect(run.out, args.join(' ')).toContain(why);
  }
  expect(existsSync(join(root, 'etc/wildshard/staging.settings'))).toBe(false);
  expect(existsSync(join(root, 'etc/wildshard/production.settings'))).toBe(false);
});

test('wildshard-config writes one setting, keeps the others and never touches the secrets', () => {
  const root = etc(), envBefore = read(root, 'staging.env');
  const first = config(root, 'set', 'staging', 'WORLD_WORKERS', '3');
  expect(first.status, first.out).toBe(0);
  expect(first.out).toContain('doing   restart wildshard-server@staging.service');
  expect(config(root, 'set', 'staging', 'WORLD_CELLS', 'grid').status).toBe(0);
  expect(config(root, 'set', 'staging', 'WORLD_WORKERS', '4').status).toBe(0);
  const settings = read(root, 'staging.settings');
  expect(settings.split('\n').filter(row => /^[A-Z]/u.test(row))).toEqual(['WORLD_CELLS=grid', 'WORLD_WORKERS=4']);
  expect(read(root, 'staging.env')).toBe(envBefore);
  expect(config(root, 'set', 'staging', 'WORLD_WORKERS', '4').out).toContain('already has WORLD_WORKERS=4');
  expect(config(root, 'set', 'production', 'WORLD_CELLS', 'grid', '--production').status).toBe(0);
  const shown = config(root, 'show', 'staging');
  expect(shown.out).toBe('WORLD_CELLS=grid\nWORLD_WORKERS=4\n');
  expect(shown.out).not.toContain('planted');
});

test('MMO-SERVER E7.8a.b1: PLAYTEST is 0 or 1 on staging, and never a production setting', () => {
  const root = etc();
  for (const value of ['1', '0']) {
    const run = config(root, 'set', 'staging', 'PLAYTEST', value);
    expect(run.status, run.out).toBe(0);
    expect(read(root, 'staging.settings')).toContain(`PLAYTEST=${value}`);
  }
  for (const value of ['2', 'yes', '', '1\nSEAT_SECRET=x']) {
    const run = config(root, 'set', 'staging', 'PLAYTEST', value);
    expect(run.status, value).toBe(1);
    expect(run.out).toContain('PLAYTEST must be 0 or 1, on staging only');
  }
  const production = config(root, 'set', 'production', 'PLAYTEST', '1', '--production');
  expect(production.status, production.out).toBe(1);
  expect(production.out).toContain('PLAYTEST must be 0 or 1, on staging only');
  expect(existsSync(join(root, 'etc/wildshard/production.settings'))).toBe(false);
});

test('wildshard-config narrows ALLOWED_ORIGINS to the game hosts, keeping the channel its own (MS3.4)', () => {
  const root = etc();
  const hosts = 'https://play.wildshard.io,https://staging.wildshard.io,https://preview.wildshard.io';
  const staging = config(root, 'set', 'staging', 'ALLOWED_ORIGINS', hosts);
  expect(staging.status, staging.out).toBe(0);
  expect(config(root, 'show', 'staging').out).toBe(`ALLOWED_ORIGINS=${hosts}\n`);
  expect(config(root, 'set', 'production', 'ALLOWED_ORIGINS', 'https://staging.wildshard.io', '--production').out).toContain('ALLOWED_ORIGINS must be');
  expect(config(root, 'set', 'production', 'ALLOWED_ORIGINS', 'https://play.wildshard.io', '--production').status).toBe(0);
});

// SA33: the placement pair. Each placement key takes one exact value or blank, and the
// two go together, as main.ts throws at boot on one without the other.
const STAGING_FILE = 'https://releases.wildshard.io/staging-placements.json';
const PLACEMENT_KEY = /^export const PLACEMENT_PUBLIC_KEY = '([0-9a-f]+)';$/mu.exec(readFileSync('src/scripts/preview-grid.ts', 'utf8'))?.[1] ?? '';

test('wildshard-config pins the placement key preview-grid.ts holds, an Ed25519 SPKI', () => {
  expect(PLACEMENT_KEY).toMatch(/^302a300506032b6570032100[0-9a-f]{64}$/u);
  expect(readFileSync(CONFIG, 'utf8')).toContain(`PLACEMENT_PUBLIC_KEY = '${PLACEMENT_KEY}'`);
});

test('wildshard-config refuses a placement file or key that is not the API\'s own, half a pair, and a crossing mode it does not know', () => {
  const root = etc(), other = PLACEMENT_KEY.slice(0, -2) + (PLACEMENT_KEY.endsWith('00') ? '01' : '00');
  for (const [args, why] of [
    [['set', 'staging', 'PLACEMENT_URL', 'https://evil.example/releases/staging-placements.json', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY], 'PLACEMENT_URL must be'],
    [['set', 'staging', 'PLACEMENT_URL', 'https://releases.wildshard.io/production-placements.json', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY], 'PLACEMENT_URL must be'],
    [['set', 'staging', 'PLACEMENT_URL', `${STAGING_FILE}?x=1`, 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY], 'PLACEMENT_URL must be'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY', other], 'PLACEMENT_PUBLIC_KEY must be'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY.toUpperCase()], 'PLACEMENT_PUBLIC_KEY must be'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE], 'go together'],
    [['set', 'staging', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY], 'go together'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY', ''], 'go together'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_URL', STAGING_FILE], 'each key once'],
    [['set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY'], 'usage'],
    [['set', 'production', 'PLACEMENT_URL', 'https://releases.wildshard.io/production-placements.json', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY], 'a production change needs --production'],
  ] as const) {
    const run = config(root, ...args);
    expect(run.status, args.join(' ')).toBe(1);
    expect(run.out, args.join(' ')).toContain(why);
  }
  expect(existsSync(join(root, 'etc/wildshard/staging.settings'))).toBe(false);
  expect(existsSync(join(root, 'etc/wildshard/production.settings'))).toBe(false);
});

test('wildshard-config sets the placement pair in one write and one restart, clears it the same way, and reads the .env for the pair', () => {
  const root = etc();
  const both = config(root, 'set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY);
  expect(both.status, both.out).toBe(0);
  expect(both.out.match(/doing {3}restart/gu)).toHaveLength(1);
  expect(config(root, 'show', 'staging').out).toBe(`PLACEMENT_URL=${STAGING_FILE}\nPLACEMENT_PUBLIC_KEY=${PLACEMENT_KEY}\n`);
  // Blanking one half would boot into the throw; blanking both is off.
  expect(config(root, 'set', 'staging', 'PLACEMENT_URL', '').out).toContain('go together');
  expect(config(root, 'set', 'staging', 'PLACEMENT_URL', '', 'PLACEMENT_PUBLIC_KEY', '').status).toBe(0);
  expect(config(root, 'show', 'staging').out).toBe('PLACEMENT_URL=\nPLACEMENT_PUBLIC_KEY=\n');
  // Production takes its own file, flagged.
  const production = config(root, 'set', 'production', 'PLACEMENT_URL', 'https://releases.wildshard.io/production-placements.json', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY, '--production');
  expect(production.status, production.out).toBe(0);
  // A pair root wrote in the .env counts: the settings file may not blank one half of it, or add the other half alone.
  const fresh = etc();
  writeFileSync(join(fresh, 'etc/wildshard/staging.env'), `SEAT_SECRET=s\nPLACEMENT_URL="${STAGING_FILE}"\nPLACEMENT_PUBLIC_KEY=${PLACEMENT_KEY}\n`);
  expect(config(fresh, 'set', 'staging', 'PLACEMENT_PUBLIC_KEY', '').out).toContain('go together');
  expect(config(fresh, 'set', 'staging', 'WORLD_SEATS', '8').status).toBe(0);
  writeFileSync(join(fresh, 'etc/wildshard/staging.env'), `SEAT_SECRET=s\nPLACEMENT_URL=${STAGING_FILE}\n`);
  expect(config(fresh, 'set', 'staging', 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY).status).toBe(0);
  expect(read(fresh, 'staging.env')).toBe(`SEAT_SECRET=s\nPLACEMENT_URL=${STAGING_FILE}\n`);
  // systemd's spacing counts too; a half pair already on the channel blocks every set, and says so.
  const spaced = etc();
  writeFileSync(join(spaced, 'etc/wildshard/staging.env'), `SEAT_SECRET=s\n  PLACEMENT_URL = ${STAGING_FILE}\n`);
  const half = config(spaced, 'set', 'staging', 'WORLD_SEATS', '8');
  expect(half.status).toBe(1);
  expect(half.out).toContain('already holds only one');
  writeFileSync(join(spaced, 'etc/wildshard/staging.env'), 'SEAT_SECRET=s\n');
  writeFileSync(join(spaced, 'etc/wildshard/staging.settings'), `PLACEMENT_PUBLIC_KEY=${PLACEMENT_KEY}\n`);
  expect(config(spaced, 'set', 'staging', 'WORLD_SEATS', '8').out).toContain('already holds only one');
  expect(config(spaced, 'set', 'staging', 'PLACEMENT_URL', STAGING_FILE).out).toContain('note    staging WORLD_CELLS is not grid');
});

test('a placement pair that leaves the server unhealthy is undone whole', () => {
  const root = etc();
  expect(config(root, 'set', 'staging', 'WORLD_SEATS', '16').status).toBe(0);
  const before = read(root, 'staging.settings');
  const bad = configWith(root, { WILDSHARD_CONFIG_TEST_HEALTHY: '0' }, 'set', 'staging', 'PLACEMENT_URL', STAGING_FILE, 'PLACEMENT_PUBLIC_KEY', PLACEMENT_KEY);
  expect(bad.status).toBe(2);
  expect(bad.out).toContain('the old settings are back');
  expect(read(root, 'staging.settings')).toBe(before);
});

test('a change that leaves the server unhealthy is undone, and the old settings are started again', () => {
  const root = etc();
  expect(config(root, 'set', 'staging', 'WORLD_SEATS', '16').status).toBe(0);
  const before = read(root, 'staging.settings');
  const bad = configWith(root, { WILDSHARD_CONFIG_TEST_HEALTHY: '0' }, 'set', 'staging', 'WORLD_SEATS', '20');
  expect(bad.status).toBe(2);
  expect(bad.out.match(/doing {3}restart/gu)).toHaveLength(2);
  expect(read(root, 'staging.settings')).toBe(before);
  const idle = configWith(root, { WILDSHARD_CONFIG_TEST_RUNNING: '0' }, 'set', 'staging', 'WORLD_SEATS', '24');
  expect(idle.status).toBe(0);
  expect(idle.out).toContain('is not running');
  expect(idle.out).not.toContain('restart');
});

test("setup.sh's split moves the settings out of the .env once, and leaves every secret there", () => {
  const root = etc();
  const split = config(root, 'split', 'production');
  expect(split.status, split.out).toBe(0);
  const env = read(root, 'production.env'), settings = read(root, 'production.settings');
  expect(env).toContain('SEAT_SECRET=planted-production-secret');
  expect(env).toContain('RELEASE_URL=');
  expect(env).not.toContain('WORLD_');
  expect(settings).toContain('WORLD_CELLS=driftwood-isle\nWORLD_WORKERS=2\nWORLD_SEATS=16\n');
  expect(settings).not.toContain('SEAT_SECRET');
  expect(config(root, 'split', 'production').out).toContain('holds no settings');
  // A quoted value moves without its quotes; one that fails its rule stays where it was, never lost.
  writeFileSync(join(root, 'etc/wildshard/staging.env'), 'SEAT_SECRET=s\nWORLD_CELLS="grid"\nWORLD_WORKERS=99\n');
  expect(config(root, 'split', 'staging').status).toBe(0);
  expect(read(root, 'staging.settings')).toContain('WORLD_CELLS=grid\n');
  expect(read(root, 'staging.env')).toBe('SEAT_SECRET=s\nWORLD_WORKERS=99\n');
  // The last assignment decides: a key whose last value fails stays whole in the .env, so the precedence never flips.
  writeFileSync(join(root, 'etc/wildshard/staging.env'), 'WORLD_SEATS=8\nWORLD_SEATS=9999\nWORLD_CELLS=a\nWORLD_CELLS=b\n');
  rmSync(join(root, 'etc/wildshard/staging.settings'));
  expect(config(root, 'split', 'staging').status).toBe(0);
  expect(read(root, 'staging.env')).toBe('WORLD_SEATS=8\nWORLD_SEATS=9999\n');
  expect(read(root, 'staging.settings')).toContain('WORLD_CELLS=b\n');
  expect(read(root, 'staging.settings')).not.toContain('WORLD_CELLS=a');
  expect(read(root, 'production.settings')).toBe(settings);
});

test('RP5: show names the store the rooms read, from the .env, and ROOMS_VERSIONED_COOK is no setting', () => {
  const root = etc();
  writeFileSync(join(root, 'etc/wildshard/staging.env'), 'SEAT_SECRET=s\nPACK_ORIGIN=https://cooked.wildshard.io\n');
  writeFileSync(join(root, 'etc/wildshard/staging.settings'), 'WORLD_SEATS=8\nROOMS_VERSIONED_COOK=1\n');
  const shown = config(root, 'show', 'staging');
  expect(shown.out).toBe('WORLD_SEATS=8\nPACK_ORIGIN=https://cooked.wildshard.io\n');
  expect(shown.out).not.toContain('SEAT_SECRET');
  const refused = config(root, 'set', 'staging', 'ROOMS_VERSIONED_COOK', '1');
  expect(refused.status).not.toBe(0);
  expect(refused.out).toContain('not a setting an agent may change');
});

/** Signed channel files, as server-release signs them, with a test key. */
function releases(rows: readonly { readonly tag: string; readonly commit: string; readonly tamper?: boolean; readonly versioned?: boolean }[]) {
  const dir = scratch(), { privateKey, publicKey } = generateKeyPairSync('ed25519');
  rows.forEach((row, index) => {
    const cooked = row.versioned === true ? {cook:{version:'1.17.0',hash:'b'.repeat(64)},shards:[{slug:'fixture',revision:1,shardVersion:'0.0.1'}]} : {shards:[]};
    const body = JSON.stringify({ channel: 'staging', serial: index + 1, engineBuild: row.commit, saveEpoch: 1, ...cooked, bundle: { name: `${row.tag}/engine-server-${row.commit}.tar.gz`, sha256: 'a'.repeat(64) }, socket: 'wss://x' });
    const signature = sign(null, Buffer.from(body), privateKey).toString('hex');
    writeFileSync(join(dir, `${String(index)}.json`), JSON.stringify({ body: row.tamper === true ? body.replace('"serial":', '"serial": ') : body, signature }));
  });
  return { dir, key: publicKey.export({ type: 'spki', format: 'der' }).toString('hex') };
}
function apply(dir: string, key: string, ...args: string[]) {
  const run = spawnSync(process.execPath, [APPLY, ...args], { encoding: 'utf8', env: { WILDSHARD_APPLY_TEST: dir, WILDSHARD_APPLY_TEST_KEY: key } });
  return { status: run.status, out: run.stdout + run.stderr };
}

test('wildshard-apply runs only a tag a signed release names, and refuses a bad tag, an unknown one or a forged file', () => {
  const good = 'b'.repeat(40), tag = `server-staging-${good}`;
  const { dir, key } = releases([{ tag, commit: good }, { tag: 'v9.9.9', commit: 'c'.repeat(40), tamper: true }]);
  const ok = apply(dir, key, tag, 'harden');
  expect(ok.status, ok.out).toBe(0);
  expect(ok.out).toContain(`${tag} is signed: engine ${good}`);
  for (const [args, why] of [
    [[tag], 'usage'], [[tag, 'bash'], 'usage'], [[tag, 'harden', '--open-443'], 'usage'],
    [['main', 'harden'], 'is not a release tag'], [['../../tmp/x', 'setup'], 'is not a release tag'], [['v1.2.3;id', 'setup'], 'is not a release tag'],
    [['v1.2.3', 'setup'], 'no signed release names v1.2.3'],
    [['v9.9.9', 'setup'], 'no signed release names v9.9.9'],
  ] as const) {
    const run = apply(dir, key, ...args);
    expect(run.status, args.join(' ')).toBe(1);
    expect(run.out, args.join(' ')).toContain(why);
  }
  // Signed by another key: the box's pinned key believes none of it.
  const other = releases([{ tag, commit: good }]);
  expect(apply(other.dir, key, tag, 'harden').out).toContain(`no signed release names ${tag}`);
});

test('AUTO-RELEASE AR2: wildshard-apply verify prints the signed commit and runs nothing', () => {
  const good = 'd'.repeat(40);
  const { dir, key } = releases([{ tag: 'v0.1.20', commit: good }]);
  const ok = apply(dir, key, 'v0.1.20', 'verify');
  expect(ok.status, ok.out).toBe(0);
  expect(ok.out).toMatch(new RegExp(`^commit {2}${good}$`, 'mu'));
  expect(ok.out).not.toContain('would');
  expect(apply(dir, key, 'v0.1.21', 'verify').status).toBe(1);
  expect(apply(dir, key, 'v0.1.20', 'verify', 'x').out).toContain('usage');
});

/** A made-up box for the cook verb: a signed v0.1.20 and v0.1.21, the real wildshard-apply behind a wrapper, a fake rebuild. */
function cookBox(rebuildText = '#!/bin/bash\n[ "$1" = --cook ] || exit 9\nset -eu\ngrep -q v0.1.21 "$WILDSHARD_CONFIG_TEST_ROOT/etc/wildshard/cook.settings" 2>/dev/null && exit "${WILDSHARD_CONFIG_TEST_REBUILD_EXIT:-0}"\necho "rebuild $1"\n', versioned = false) {
  const root = etc(), one = 'e'.repeat(40), two = 'f'.repeat(40);
  writeFileSync(join(root, 'etc/wildshard/cook.env'), 'COOK_ENGINE_REF=v0.1.18\nWILDSHARD_BUILD=0000000000000000000000000000000000000000\nCOOK_NOTIFY_TOKEN=planted-cook-secret\n');
  const { dir, key } = releases([{ tag: 'v0.1.20', commit: one }, { tag: 'v0.1.21', commit: two }, {tag: `server-staging-${two}`, commit: two, versioned}]);
  const wrapper = join(root, 'apply'), rebuild = join(root, 'rebuild.sh');
  // The test's own Node, never PATH's: the push gate's gate-bin/node shim needs WS_GATE_NODE, which configWith drops.
  writeFileSync(wrapper, `#!/bin/bash\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(APPLY)} "$@"\n`, { mode: 0o755 });
  writeFileSync(rebuild, rebuildText, { mode: 0o755 });
  const env = { WILDSHARD_CONFIG_TEST_APPLY: wrapper, WILDSHARD_CONFIG_TEST_REBUILD: rebuild, WILDSHARD_APPLY_TEST: dir, WILDSHARD_APPLY_TEST_KEY: key };
  return { root, one, two, run: (extra: Readonly<Record<string, string>>, ...args: string[]) => configWith(root, { ...env, ...extra }, ...args) };
}

test('AUTO-RELEASE AR4: wildshard-config cook moves the cook to a signed tag and its build, and never touches cook.env', () => {
  const { root, one, run } = cookBox();
  const env = read(root, 'cook.env');
  expect(run({}, 'show', 'cook').out).toContain('no cook.settings');
  const moved = run({}, 'cook', 'v0.1.20');
  expect(moved.status, moved.out).toBe(0);
  expect(moved.out).toContain('rebuild --cook');
  expect(moved.out).toContain(`ok      the cook worker runs v0.1.20 (${one.slice(0, 8)})`);
  expect(read(root, 'cook.settings')).toContain(`COOK_ENGINE_REF=v0.1.20\nWILDSHARD_BUILD=${one}\n`);
  expect(read(root, 'cook.env')).toBe(env);
  expect(run({}, 'show', 'cook').out).toBe(`COOK_ENGINE_REF=v0.1.20\nWILDSHARD_BUILD=${one}\nok      cook.env names no packs bucket\n`);
  // RP6, RP12: whether cook.env still holds the retired packs bucket's rows, by name, never a value
  const retired = `R2_${'BUCKET_PACKS'}`;
  writeFileSync(join(root, 'etc/wildshard/cook.env'), `${env}${retired}=planted-bucket\n`);
  expect(run({}, 'show', 'cook').out).toContain(`retired cook.env still names ${retired}`);
  expect(run({}, 'show', 'cook').out).not.toContain('planted-bucket');
  writeFileSync(join(root, 'etc/wildshard/cook.env'), env);
  expect(run({}, 'cook', 'v0.1.20').out).toContain('already names v0.1.20');
  for (const [args, why] of [
    [['cook', 'v0.1.19'], 'v0.1.19 is not a tag a signed release names'],
    [['cook', 'main'], 'usage: wildshard-config cook vX.Y.Z'],
    [['cook', 'v0.1.20;id'], 'usage: wildshard-config cook vX.Y.Z'],
    [['cook', 'v0.1.20', 'x'], 'usage: wildshard-config cook vX.Y.Z'],
    [['set', 'cook', 'COOK_NOTIFY_TOKEN', 'x'], 'moves with: wildshard-config cook'],
    [['set', 'cook', 'COOK_ENGINE_REF', 'v0.1.20'], 'moves with: wildshard-config cook'],
  ] as const) {
    const refused = run({}, ...args);
    expect(refused.status, args.join(' ')).toBe(1);
    expect(refused.out, args.join(' ')).toContain(why);
  }
  expect(read(root, 'cook.settings')).toContain('COOK_ENGINE_REF=v0.1.20\n');
  expect(read(root, 'cook.env')).toBe(env);
});

test('AUTO-RELEASE AR4: a cook move that does not come up is undone, and an old rebuild.sh is refused before any write', () => {
  const { root, run } = cookBox();
  expect(run({}, 'cook', 'v0.1.20').status).toBe(0);
  const before = read(root, 'cook.settings');
  const bad = run({ WILDSHARD_CONFIG_TEST_REBUILD_EXIT: '1' }, 'cook', 'v0.1.21');
  expect(bad.status, bad.out).toBe(1);
  expect(bad.out).toContain('the old tag is back');
  expect(read(root, 'cook.settings')).toBe(before);
  // A comment that only mentions --cook is not the flag.
  const old = cookBox('#!/bin/bash\n# one day: --cook\necho old\n');
  const refused = old.run({}, 'cook', 'v0.1.20');
  expect(refused.status).toBe(1);
  expect(refused.out).toContain('has no --cook yet');
  expect(existsSync(join(old.root, 'etc/wildshard/cook.settings'))).toBe(false);
});

test('async staging uploads cook with the signed staging build before production is tagged', () => {
  const {root, two, run} = cookBox();
  const before = read(root, 'cook.env');
  const tag = `server-staging-${two}`;
  const moved = run({}, 'cook', tag);
  expect(moved.status, moved.out).toBe(0);
  expect(read(root, 'cook.settings')).toContain(`COOK_ENGINE_REF=${tag}\nWILDSHARD_BUILD=${two}\n`);
  expect(read(root, 'cook.env')).toBe(before);
  expect(run({}, 'cook', `server-staging-${'d'.repeat(40)}`).status).toBe(1);
  expect(read(root, 'cook.settings')).toContain(`WILDSHARD_BUILD=${two}\n`);
});

test('wildshard-apply never reads a file a channel user owns', () => {
  expect(readFileSync(APPLY, 'utf8')).not.toMatch(/\/var\/lib\/wildshard\/\$\{channel\}|bundles/u);
});

test("wildshard-apply pins the same release public key setup.sh embeds", () => {
  const embedded = /^EXPECTED_RELEASE_PUBLIC_KEY=([0-9a-f]+)$/mu.exec(readFileSync('src/scripts/vps/setup.sh', 'utf8'))?.[1];
  expect(embedded).toMatch(/^302a300506032b6570032100[0-9a-f]{64}$/u);
  expect(readFileSync(APPLY, 'utf8')).toContain(`const RELEASE_PUBLIC_KEY = '${embedded ?? ''}';`);
});

/** The two allowlist lines harden-apply.sh writes, built by its own code. */
function sudoers(): { readonly raynos: string; readonly agent: string } {
  const start = harden.indexOf('units=(wildshard-server@production'), end = harden.indexOf('sudoers=$(umask 077; mktemp)');
  const agent = /^agent_rules=.*$/mu.exec(harden)?.[0] ?? '';
  const run = spawnSync('bash', ['-c', `OPT=/opt/wildshard-vps; ${harden.slice(start, end)}\n${agent}\nprintf 'raynos ALL=(root) NOPASSWD: %s\\nwildshard-agent ALL=(root) NOPASSWD: %s\\n' "\${rules#, }" "\${agent_rules#, }"`], { encoding: 'utf8' });
  const [raynos = '', agentLine = ''] = run.stdout.trim().split('\n');
  return { raynos, agent: agentLine };
}

test("the agent's allowlist is raynos's fixed commands, the demo's three verbs (A23), the two helpers and the root-owned scripts, and parses", () => {
  const { raynos, agent } = sudoers();
  const commands = (line: string) => line.replace(/^\S+ ALL=\(root\) NOPASSWD: /u, '').split(', ');
  const extra = commands(agent).filter(command => !commands(raynos).includes(command));
  expect(commands(raynos)).toContain('/usr/local/sbin/wildshard-lynis ""');
  expect(extra).toEqual([...['start', 'stop', 'restart'].map(verb => `/usr/bin/systemctl ${verb} wildshard-rust-engine-test`), '/usr/local/sbin/wildshard-config', '/usr/local/sbin/wildshard-apply', '/usr/bin/bash /opt/wildshard-vps/rebuild.sh', '/usr/bin/bash /opt/wildshard-vps/harden.sh']);
  expect(commands(raynos).every(command => commands(agent).includes(command))).toBe(true);
  for (const command of commands(agent)) {
    expect(command, command).toMatch(/^\/(?:usr\/(?:local\/)?s?bin)\//u);
    expect(command, command).not.toMatch(/[*?[\]]|\bALL\b|sudoedit|(?:^|\/)sh(?:\s|$)|\/tmp\/|\/home\//u);
  }
  expect(commands(raynos)).not.toContain('/usr/local/sbin/wildshard-apply');
  const visudo = '/usr/sbin/visudo';
  if (existsSync(visudo)) {
    const file = join(scratch(), '21-wildshard-agent');
    writeFileSync(file, `${raynos}\n${agent}\n`);
    const checked = spawnSync(visudo, ['-cqf', file], { encoding: 'utf8' });
    expect(checked.status, checked.stderr).toBe(0);
  }
});

test("the agent logs in by root's copy of its key only, and sshd lets in raynos and it alone", () => {
  const drop = /cat > \/dev\/null|put \/etc\/ssh\/sshd_config\.d\/10-wildshard\.conf 644 root:root VH3 <<'EOF'\n([\s\S]*?)\nEOF/u.exec(harden)?.[1] ?? '';
  expect(drop.split('\n').filter(row => row.startsWith('AllowUsers'))).toEqual(['AllowUsers raynos wildshard-agent']);
  for (const want of ['PasswordAuthentication no', 'PermitRootLogin no', 'AllowTcpForwarding no', 'AllowAgentForwarding no', 'MaxSessions 2', 'LogLevel VERBOSE']) expect(drop).toContain(want);
  expect(harden).toContain('passwd -l "$AGENT"');
  expect(harden).toContain('if put "/etc/ssh/authorized_keys/$AGENT" 644 root:root J266 < <(cat "$HERE/wildshard-agent.pub"; printf \'%s %s\\n\' "$BOX_GATE_OPTIONS" "$(cat "$HERE/wildshard-ci.pub")"); then :; fi');
  // MA7c: the workflows' key is forced to the gate, with every forwarding and the tty off, and the gate is installed first.
  expect(harden).toContain(`BOX_GATE_OPTIONS='restrict,command="/usr/local/sbin/wildshard-box-gate"'`);
  expect(harden.indexOf('install -m 755 -o root -g root "$HERE/wildshard-box-gate" /usr/local/sbin/wildshard-box-gate')).toBeLessThan(harden.indexOf('put "/etc/ssh/authorized_keys/$AGENT"'));
  // The Match is the file's last block, so nothing after it is scoped to the agent by accident.
  expect(drop.trimEnd().split('\n').slice(-2)).toEqual(['Match User wildshard-agent', '    AuthorizedKeysFile /etc/ssh/authorized_keys/wildshard-agent']);
  expect(harden).not.toMatch(/\/home\/\$AGENT/u);
  expect(harden).not.toMatch(/usermod[^\n]*\bsudo\b[^\n]*wildshard-agent|-aG sudo "\$AGENT"/u);
  for (const file of ['wildshard-agent.pub', 'wildshard-ci.pub']) {
    const key = readFileSync(`src/scripts/vps/${file}`, 'utf8').trim().split('\n');
    expect(key).toHaveLength(1);
    expect(key[0]).toMatch(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5[A-Za-z0-9+/]+=* \S/u);
    expect(key[0]).not.toContain('PRIVATE');
  }
  expect(readFileSync('src/scripts/vps/wildshard-ci.pub', 'utf8')).not.toBe(readFileSync('src/scripts/vps/wildshard-agent.pub', 'utf8'));
  // sudo and SSH sessions reach Sentry through PAM for every account, the agent's too (VH14).
  expect(harden).toMatch(/for service in sshd sudo login; do/u);
});


test('async upload provisions staging credentials from stdin, keeps them private and rolls back on health failure', () => {
  const root = etc(), path = join(root, 'etc/wildshard'), rebuild = join(root, 'rebuild.sh');
  writeFileSync(join(path, 'cook.env'), 'R2_COOKED_ACCESS_KEY_ID=fixture\n');
  writeFileSync(rebuild, '#!/usr/bin/env bash\nexit 0\n');
  const before = read(root, 'production.env');
  const payload = JSON.stringify({cookKey: 'a'.repeat(64), activationToken: 'b'.repeat(64)});
  const run = (input: string, healthy = '1', channel = 'staging') => spawnSync('python3', [CONFIG, 'async-upload', channel], {input, encoding: 'utf8', env: {PATH: process.env['PATH'] ?? '', WILDSHARD_CONFIG_TEST_ROOT: root, WILDSHARD_CONFIG_TEST_RUNNING: '1', WILDSHARD_CONFIG_TEST_HEALTHY: healthy, WILDSHARD_CONFIG_TEST_REBUILD: rebuild}});
  const success = run(payload);
  expect(success.status, success.stderr).toBe(0);
  expect(success.stdout + success.stderr).not.toContain('a'.repeat(64));
  expect(success.stdout + success.stderr).not.toContain('b'.repeat(64));
  expect(read(root, 'staging.env')).toContain(`COOK_ACTIVATION_TOKEN=${'b'.repeat(64)}`);
  expect(read(root, 'cook.env')).toContain(`COOK_SIGNING_KEY=${'a'.repeat(64)}`);
  expect(read(root, 'cook.env')).toContain(`COOK_STAGING_ACTIVATION_TOKEN=${'b'.repeat(64)}`);
  expect(statSync(join(path, 'staging.env')).mode & 0o777).toBe(0o600);
  expect(statSync(join(path, 'cook.env')).mode & 0o777).toBe(0o600);
  expect(config(root, 'show', 'staging').out).not.toContain('COOK_ACTIVATION_TOKEN');
  const kept = [read(root, 'staging.env'), read(root, 'cook.env')];
  const failed = run(JSON.stringify({cookKey: 'c'.repeat(64), activationToken: 'd'.repeat(64)}), '0');
  expect(failed.status).toBe(2);
  expect([read(root, 'staging.env'), read(root, 'cook.env')]).toEqual(kept);
  expect(run(payload, '1', 'production').status).toBe(1);
  expect(run(JSON.stringify({cookKey: 'short', activationToken: 'b'.repeat(64)})).status).toBe(1);
  expect(read(root, 'production.env')).toBe(before);
});

test('cook-store stages only scoped R2 credentials without switching or restarting the cook', () => {
  const root = etc(), path = join(root, 'etc/wildshard/cook.env');
  const before = 'R2_ACCOUNT_ID=fixture\n';
  const keys = {R2_COOKED_ACCESS_KEY_ID: 'b'.repeat(32), R2_COOKED_SECRET_ACCESS_KEY: 'c'.repeat(64)};
  writeFileSync(path, before);
  const run = (input: unknown) => spawnSync('python3', [CONFIG, 'cook-store', 'stage'], {input: JSON.stringify(input), encoding: 'utf8',
    env: {PATH: process.env['PATH'] ?? '', WILDSHARD_CONFIG_TEST_ROOT: root}});
  const success = run(keys);
  expect(success.status, success.stderr).toBe(0);
  expect(success.stdout + success.stderr).not.toContain(keys.R2_COOKED_ACCESS_KEY_ID);
  expect(success.stdout + success.stderr).not.toContain(keys.R2_COOKED_SECRET_ACCESS_KEY);
  const staged = read(root, 'cook.env');
  expect(staged).toBe(before + Object.entries(keys).map(([key, value]) => `${key}=${value}\n`).join(''));
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(run({...keys, COOK_VERSIONED_STORE: '1'}).status).toBe(1);
  expect(run({...keys, R2_COOKED_SECRET_ACCESS_KEY: 'invalid'}).status).toBe(1);
  expect(read(root, 'cook.env')).toBe(staged);
});

test('PV25 only a signed versioned staging tag with staged credentials moves the cook, and health failure restores the settings (RP6: no store switch)', () => {
  const rebuild = '#!/bin/bash\n[ "$1" = --cook ] || exit 9\n' +
    'if grep -q "^COOK_ENGINE_REF=server-staging-" "$WILDSHARD_CONFIG_TEST_ROOT/etc/wildshard/cook.settings"; then exit "${WILDSHARD_CONFIG_TEST_REBUILD_EXIT:-0}"; fi\n';
  const legacy = cookBox(rebuild);
  expect(legacy.run({}, 'cook-store', 'enable', `server-staging-${legacy.two}`).out).toContain('no signed staging cook address');
  const {root,two,run} = cookBox(rebuild, true), tag = `server-staging-${two}`;
  expect(run({}, 'cook', 'v0.1.20').status).toBe(0);
  const settings = read(root, 'cook.settings');
  expect(run({}, 'cook-store', 'enable', tag).out).toContain('stage the scoped cooked bucket credentials');
  expect(run({}, 'cook-store', 'enable', 'v0.1.20').status).toBe(1);
  expect(read(root, 'cook.settings')).toBe(settings);

  const id = 'b'.repeat(32), secret = 'c'.repeat(64);
  const env = read(root, 'cook.env') + `R2_COOKED_ACCESS_KEY_ID=${id}\nR2_COOKED_SECRET_ACCESS_KEY=${secret}\n`;
  writeFileSync(join(root, 'etc/wildshard/cook.env'), env);
  const failed = run({WILDSHARD_CONFIG_TEST_REBUILD_EXIT:'1'}, 'cook-store', 'enable', tag);
  expect(failed.status, failed.out).toBe(1);
  expect(read(root, 'cook.settings')).toBe(settings);
  const enabled = run({}, 'cook-store', 'enable', tag);
  expect(enabled.status, enabled.out).toBe(0);
  expect(enabled.out).not.toContain(secret);
  expect(read(root, 'cook.settings')).toContain(`COOK_ENGINE_REF=${tag}\nWILDSHARD_BUILD=${two}\n`);
  expect(read(root, 'cook.settings')).not.toContain('COOK_VERSIONED_STORE');
  expect(run({}, 'cook', tag).status).toBe(0);
  // RP6: there is no way back to the packs bucket
  expect(run({}, 'cook-store', 'legacy', 'v0.1.20').status).toBe(1);
  expect(read(root, 'cook.env')).toBe(env);
});

test('OB11: cook-sentry puts one Sentry DSN from stdin into cook.env, never prints it, and rolls back on a failed cook', () => {
  const root = etc(), path = join(root, 'etc/wildshard'), rebuild = join(root, 'rebuild.sh'), broken = join(root, 'rebuild-broken.sh');
  writeFileSync(join(path, 'cook.env'), 'R2_COOKED_ACCESS_KEY_ID=fixture\nSENTRY_DSN=https://0000@old.invalid/1\n');
  writeFileSync(rebuild, '#!/usr/bin/env bash\nexit 0\n');
  writeFileSync(broken, '#!/usr/bin/env bash\nexit 1\n');
  const dsn = `https://${'e'.repeat(32)}@o123456.ingest.us.sentry.io/7654321`;
  const run = (input: string, script = rebuild, args = ['cook-sentry']) => spawnSync('python3', [CONFIG, ...args], {input, encoding: 'utf8',
    env: {PATH: process.env['PATH'] ?? '', WILDSHARD_CONFIG_TEST_ROOT: root, WILDSHARD_CONFIG_TEST_REBUILD: script}});
  const done = run(`${dsn}\n`);
  expect(done.status, done.stderr).toBe(0);
  expect(done.stdout + done.stderr).not.toContain('e'.repeat(32));
  expect(read(root, 'cook.env')).toBe(`R2_COOKED_ACCESS_KEY_ID=fixture\nSENTRY_DSN=${dsn}\n`);
  expect(statSync(join(path, 'cook.env')).mode & 0o777).toBe(0o600);
  expect(run(dsn).stdout).toContain('already');
  const kept = read(root, 'cook.env');
  const failed = run(`https://${'f'.repeat(32)}@o1.ingest.sentry.io/2`, broken);
  expect(failed.status).toBe(2);
  expect(read(root, 'cook.env')).toBe(kept);
  for (const bad of ['', 'https://evil.example/1', `${dsn}\nCOOK_SIGNING_KEY=x`, `http://${'e'.repeat(32)}@o1.ingest.sentry.io/2`]) expect(run(bad).status).toBe(1);
  expect(run(dsn, rebuild, ['cook-sentry', dsn]).status).toBe(1);
  expect(read(root, 'cook.env')).toBe(kept);
  // --test sends one event to the DSN cook.env names (the test root only says it would) and never prints the key.
  const probe = run('', rebuild, ['cook-sentry', '--test']);
  expect(probe.status, probe.stderr).toBe(0);
  expect(probe.stdout).toMatch(/would {3}send test event [0-9a-f]{32}/u);
  expect(probe.stdout + probe.stderr).not.toContain('e'.repeat(32));
  writeFileSync(join(path, 'cook.env'), 'R2_COOKED_ACCESS_KEY_ID=fixture\n');
  expect(run('', rebuild, ['cook-sentry', '--test']).status).toBe(1);
});

test('FER16: cook-purge puts the purge token from stdin into cook.env, never prints it, and rolls back on a failed cook', () => {
  const root = etc(), path = join(root, 'etc/wildshard'), rebuild = join(root, 'rebuild.sh'), broken = join(root, 'rebuild-broken.sh');
  writeFileSync(join(path, 'cook.env'), 'R2_COOKED_ACCESS_KEY_ID=fixture\nCLOUDFLARE_PURGE_TOKEN=old-made-up-token-000000\n');
  writeFileSync(rebuild, '#!/usr/bin/env bash\nexit 0\n');
  writeFileSync(broken, '#!/usr/bin/env bash\nexit 1\n');
  const token = `made-up_${'t'.repeat(40)}`, zone = 'a'.repeat(32), file = `CLOUDFLARE_PURGE_TOKEN=${token}\nCLOUDFLARE_PURGE_ZONE_ID=${zone}\n`;
  const run = (input: string, script = rebuild, args = ['cook-purge']) => spawnSync('python3', [CONFIG, ...args], {input, encoding: 'utf8',
    env: {PATH: process.env['PATH'] ?? '', WILDSHARD_CONFIG_TEST_ROOT: root, WILDSHARD_CONFIG_TEST_REBUILD: script}});
  const done = run(file);
  expect(done.status, done.stderr).toBe(0);
  expect(done.stdout + done.stderr).not.toContain(token);
  expect(read(root, 'cook.env')).toBe(`R2_COOKED_ACCESS_KEY_ID=fixture\nCLOUDFLARE_PURGE_TOKEN=${token}\nCLOUDFLARE_PURGE_ZONE_ID=${zone}\n`);
  expect(statSync(join(path, 'cook.env')).mode & 0o777).toBe(0o600);
  expect(run(file).stdout).toContain('already');
  const kept = read(root, 'cook.env');
  expect(run(`CLOUDFLARE_PURGE_TOKEN=${'n'.repeat(40)}\nCLOUDFLARE_PURGE_ZONE_ID=${zone}\n`, broken).status).toBe(2);
  expect(read(root, 'cook.env')).toBe(kept);
  for (const bad of ['', `CLOUDFLARE_PURGE_TOKEN=${token}\n`, `${file}COOK_SIGNING_KEY=x\n`, `CLOUDFLARE_PURGE_TOKEN=${token}\nCLOUDFLARE_PURGE_ZONE_ID=not-hex\n`,
    `${file}CLOUDFLARE_PURGE_TOKEN=${token}\n`]) expect(run(bad).status, bad).toBe(1);
  expect(run(file, rebuild, ['cook-purge', token]).status).toBe(1);
  expect(read(root, 'cook.env')).toBe(kept);
});
