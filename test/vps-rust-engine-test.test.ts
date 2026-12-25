// oxlint-disable-next-line import/no-nodejs-modules -- The real scripts print what they write, and judge a real certificate.
import { spawnSync } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- Throwaway keys in the checkout's tmp/.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';

// RUST-ENGINE-TEST (Jake, 2026-12-24, ask A23): a demo beside the game on the same box. What these hold: without its certificate the
// Caddyfile is the rooms' alone; with it there is one site more and the rooms' two are the same bytes; the agents' sudo list
// grows by the three verbs of its one service (test/vps-agent.test.ts holds the list); root never opens a path that account controls.
const STEP = resolve('src/scripts/vps/harden-rust-engine-test.sh'), CADDY = resolve('src/scripts/vps/harden-caddy.sh');
const HOST = 'rust-engine-test.wildshard.io';

function print(script: string, ...args: string[]): string {
  const run = spawnSync('bash', [script, '--print', ...args], { encoding: 'utf8' });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout;
}
const rooms = print(CADDY, '203.0.113.7'), both = print(CADDY, '203.0.113.7', 'rust-engine-test'), site = both.slice(rooms.length);

/** The block that starts with this line, to the closing brace at the same depth. */
function block(text: string, line: string): string {
  const start = text.indexOf(`${line}\n`), indent = /^\t*/u.exec(line)?.[0] ?? '';
  expect(start, line).toBeGreaterThanOrEqual(0);
  return text.slice(start, text.indexOf(`\n${indent}}\n`, start) + indent.length + 3);
}

test('without the certificate the Caddyfile is the rooms\' alone; with it, the same bytes and one site after them', () => {
  expect(rooms).not.toContain('rust-engine');
  expect(both.startsWith(rooms)).toBe(true);
  expect([...both.matchAll(/^https:\/\/(\S+) \{$/gmu)].map(match => match[1])).toEqual(['rooms.wildshard.io', 'rooms-staging.wildshard.io', HOST]);
  expect(site.startsWith(`\nhttps://${HOST} {\n`)).toBe(true);
  // The site goes in only by a certificate that fits its key, and only then does the restart stamp count the two.
  const script = readFileSync(CADDY, 'utf8');
  expect(script).toContain('demo=; loaded=("$CERT" "$KEY" "$PULL_CA")\nif demo_ready; then demo=rust-engine-test; loaded+=("$DEMO_CERT" "$DEMO_KEY"); fi\n');
});

test('the site has the rooms\' lock with its own certificate, and writes no address down', () => {
  const tls = (text: string) => block(text, /^\ttls .*$/mu.exec(text)?.[0] ?? 'no tls').split('\n');
  expect(tls(site)[0]).toBe('\ttls /etc/caddy/origin/rust-engine-test.pem /etc/caddy/origin/rust-engine-test.key {');
  expect(tls(site).slice(1)).toEqual(tls(rooms).slice(1));
  expect(site).toContain('\n\tlog_skip\n');
  expect(site).not.toMatch(/^\s*log\b(?!_skip)/mu);
  expect(site).toContain('\thandle_errors {\n\t\trespond {err.status_code}\n\t}\n');
});

test('everything goes to 8793 under its own loopback name, with the address Cloudflare gave', () => {
  const proxies = [...site.matchAll(/reverse_proxy (\S+) \{\n([\s\S]*?)\n\t\t\}/gu)];
  expect(proxies.length).toBe(2);
  for (const [, to, rules] of proxies) {
    expect(to).toBe('127.0.0.1:8793');
    for (const rule of ['header_up Host 127.0.0.1:8793', 'header_up X-Real-IP {client_ip}', 'header_up -CF-Connecting-IP']) expect(rules).toContain(rule);
  }
  // A file of 70 MB takes the time it takes, and is passed on as it comes.
  expect(site).not.toMatch(/response_header_timeout|read_timeout|write_timeout|request_buffers|response_buffers/u);
});

test('/live is a socket for the site\'s own page alone, and its numbers stay on the box', () => {
  const live = block(site, '\thandle /live {');
  const refused = block(live, '\t\t@refused not {');
  expect(refused.split('\n').slice(1, -2).map(line => line.trim())).toEqual(['method GET', 'header Connection *Upgrade*', 'header Upgrade websocket',
    'header_regexp Origin ^https://rust-engine-test\\.wildshard\\.io$']);
  expect(live).toContain('\t\trespond @refused 403\n');
  expect(block(site, '\thandle /live/* {')).toBe('\thandle /live/* {\n\t\trespond 404\n\t}\n');
  const rest = block(site, '\thandle {');
  for (const line of ['@upgrade header Upgrade *', 'respond @upgrade 404', '@writes not method GET HEAD', 'respond @writes 405']) expect(rest).toContain(`\t\t${line}\n`);
});

test('only whole files of the page are packed, and only the page itself loses the two isolation headers', () => {
  expect(block(site, '\t@packed {')).toBe('\t@packed {\n\t\tnot header Range *\n\t\tnot path /data/* *.wshard *.wsworld *.winds *.carries *.water\n\t}\n');
  expect([...site.matchAll(/^\s*encode .*$/gmu)].map(match => match[0].trim())).toEqual(['encode @packed zstd gzip']);
  expect(site).toContain('\t@page path / /index.html\n\theader @page {\n\t\t-Cross-Origin-Opener-Policy\n\t\t-Cross-Origin-Embedder-Policy\n\t}\n');
  expect(site.split('Cross-Origin').length - 1).toBe(2);
});

test('the unit gives the game the first word, has no way out, and lets only its own user open the release', () => {
  const unit = print(STEP), lines = unit.split('\n');
  for (const line of ['DynamicUser=yes', 'AllowedCPUs=11-12', 'CPUQuota=100%', 'CPUWeight=10', 'IOWeight=10', 'Nice=10', 'MemoryMax=1G', 'TasksMax=1200', 'LimitNOFILE=8192',
    'Restart=always', 'IPAddressDeny=any', 'IPAddressAllow=localhost', 'SocketBindDeny=any', 'SocketBindAllow=ipv4:tcp:8793', 'RestrictAddressFamilies=AF_INET', 'CapabilityBoundingSet=',
    'NoNewPrivileges=yes', 'ProtectSystem=strict', 'ProtectHome=yes']) expect(lines, line).toContain(line);
  // The start command itself is root's, in the unit; the release folder's own `start` file is never run.
  const at = '/var/lib/rust-engine-test/current';
  expect(lines).toContain(`ExecStart=/usr/bin/env ${at}/server --dir ${at}/page --data ${at}/data --port 8793 --behind yes --pages https://${HOST} --per-address 32`);
  expect(lines).toContain(`ExecCondition=/usr/bin/test -x ${at}/server`);
  // systemd itself is handed no path in there: no condition, folder, environment or mount of the agents'.
  const named = lines.filter(line => !line.startsWith('#') && line.includes('/var/lib/rust-engine-test'));
  expect(named.map(line => line.slice(0, line.indexOf('=')))).toEqual(['ExecCondition', 'ExecStart']);
});

test('the demo\'s step runs before the proxy, which reads what it made, and is never fatal to it', () => {
  const apply = readFileSync(resolve('src/scripts/vps/harden-apply.sh'), 'utf8');
  const step = apply.indexOf('if ! "$HERE/harden-rust-engine-test.sh"; then say warn RET');
  expect(step).toBeGreaterThan(0);
  expect(step).toBeLessThan(apply.indexOf('"$HERE/harden-caddy.sh"'));
});

test('root reads the offered certificate only through the agents\' own user, briefly and at most 16 KiB', () => {
  const script = readFileSync(STEP, 'utf8'), code = script.split('\n').filter(line => !line.trimStart().startsWith('#'));
  expect(code.filter(line => line.includes('$OFFERED') && !line.includes('say '))).toEqual([
    'offered=$(timeout 10 runuser -u "$AGENT" -- head -c 16384 "$OFFERED" 2>/dev/null | tr -d \'\\0\') || offered=']);
});

// --- The certificate's judge, with real keys and a made-up CA in the pinned one's place.
let top = '';
const openssl = (...args: string[]) => { const run = spawnSync('openssl', args, { cwd: top, encoding: 'utf8' }); expect(run.status, run.stderr).toBe(0); return run.stdout; };
const key = (name: string) => openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`);
function ca(name: string): void {
  key(name);
  writeFileSync(join(top, 'ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=made-up signer\n[v3]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
  openssl('req', '-x509', '-new', '-key', `${name}.key`, '-config', 'ca.cnf', '-days', '2', '-out', `${name}.pem`);
}
function signed(name: string, by: string, owner: string, names: string): string {
  openssl('req', '-new', '-key', `${owner}.key`, '-subj', '/CN=made-up', '-out', `${name}.csr`);
  writeFileSync(join(top, 'leaf.cnf'), `subjectAltName=${names}\nextendedKeyUsage=serverAuth\n`);
  openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${by}.pem`, '-CAkey', `${by}.key`, '-set_serial', '7', '-days', '1', '-extfile', 'leaf.cnf', '-out', `${name}.pem`);
  return readFileSync(join(top, `${name}.pem`), 'utf8');
}
const judge = (input: string, authority = 'ca.pem') => spawnSync('bash', [STEP, '--certificate', join(top, 'site.key'), join(top, authority)], { encoding: 'utf8', input });
beforeAll(() => {
  mkdirSync('tmp/vps-rust-engine-test', { recursive: true });
  top = mkdtempSync(resolve('tmp/vps-rust-engine-test/keys-'));
  for (const name of ['site', 'other']) key(name);
  for (const name of ['ca', 'stranger']) ca(name);
});
afterAll(() => { rmSync(top, { recursive: true, force: true }); });

test('a certificate is taken only for this key, this one name and this signer, and nothing but it is written', () => {
  const good = signed('good', 'ca', 'site', `DNS:${HOST}`);
  const taken = judge(`words before it\n${good}and after it\n${good}`);
  expect(taken.status, taken.stderr).toBe(0);
  expect(taken.stdout).toBe(good);
  const refused: readonly (readonly [string, string])[] = [
    ['', 'it is no certificate'], ['-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n', 'it is no certificate'],
    [signed('key', 'ca', 'other', `DNS:${HOST}`), 'it is for another key'],
    [signed('wide', 'ca', 'site', `DNS:${HOST},DNS:rooms.wildshard.io`), `it names 'DNS:${HOST},DNS:rooms.wildshard.io', not ${HOST} alone`],
    [signed('star', 'ca', 'site', 'DNS:*.wildshard.io'), "it names 'DNS:*.wildshard.io'"],
    [signed('strange', 'stranger', 'site', `DNS:${HOST}`), 'it is not signed by the pinned Origin CA'],
  ];
  for (const [input, why] of refused) {
    const run = judge(input);
    expect(run.status, why).toBe(1); expect(run.stdout, why).toBe(''); expect(run.stderr).toContain(why);
  }
});

test('the pinned signer is Cloudflare\'s Origin CA root for ECC, and a made-up CA is not taken for it', () => {
  const pinned = /ORIGIN_CA='(-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----)'/u.exec(readFileSync(STEP, 'utf8'))?.[1] ?? '';
  writeFileSync(join(top, 'pinned.pem'), `${pinned}\n`);
  expect(openssl('x509', '-in', 'pinned.pem', '-noout', '-fingerprint', '-sha256').toUpperCase())
    .toContain('AA:63:69:7A:22:76:4B:67:B2:13:4C:E1:4C:B5:69:0E:A3:36:94:0B:93:98:61:13:F4:95:45:91:78:32:D8:0D');
  expect(judge(signed('made', 'ca', 'site', `DNS:${HOST}`), 'pinned.pem').stderr).toContain('it is not signed by the pinned Origin CA');
});
