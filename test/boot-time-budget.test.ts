// PLAY-IN-30S TP9 (J546): Pine's phone boot to PLAY is a budget with a 30 s hard cap; a stuck visit fails it.
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {bootMeasures, bootProfile} from '../src/scripts/loading-flow/bootMeasures.mjs';
import {capFor} from '../src/scripts/budgets/files.mjs';
import {verdict} from '../src/scripts/budgets/verdict.mjs';
import {hostedKeys, phoneBootReds, receiptLine} from '../src/scripts/loading-flow/release-boot.mjs';
import {calibratedThrottle, CHROMIUM_SPREAD, hostVerdict, readBootReference, softwareGpu, WEBKIT_SLOWEST} from '../src/scripts/loading-flow/bootHost.mjs';

const caps = JSON.parse(readFileSync('budgets/caps.json', 'utf8'));
const card = (total: number) => ({total, start: 700, download: 6000, load: total - 6700});

test('each visit is a boot measure on its zone pin, and the 30 s cap covers WebKit and the slowed Chromium', () => {
  const {measures} = bootMeasures([{visit: 'first', ready: true, card: card(13058.4)}, {visit: 'return', ready: true, card: card(7616)}],
    {zone: 'pine-hollow', profile: bootProfile('webkit', 1), pin: '3a6e68501dfe58aed7d4', timeout: 180000});
  expect(measures['boot/phone/pine-hollow/first']).toEqual({value: 13058, contentKey: 'pine-hollow@3a6e68501dfe', detail: {start: 700, download: 6000, load: 6358}});
  expect(measures['boot/phone/pine-hollow/return']?.value).toBe(7616);
  for (const key of ['boot/phone/pine-hollow/first', `boot/${bootProfile('chromium', 4)}/pine-hollow/first`]) expect(capFor(caps, key)).toMatchObject({hard: 30000, unit: 'ms', decision: 'J546'});
  expect(capFor(caps, 'boot/phone/pine-hollow/return')).toMatchObject({target: 10000});
});

test('a visit that never reached READY reads as the whole timeout, over the hard cap', () => {
  const {measures} = bootMeasures([{visit: 'return', ready: false, card: card(Number.NaN)}], {zone: 'pine-hollow', profile: 'phone', pin: undefined, timeout: 180000});
  expect(measures['boot/phone/pine-hollow/return']).toMatchObject({value: 180000, contentKey: 'pine-hollow@unpinned'});
  expect(measures['boot/phone/pine-hollow/return']?.value).toBeGreaterThan(capFor(caps, 'boot/phone/pine-hollow/return')?.hard ?? 0);
});

// TP19: the ubuntu runner read Pine 51 to 86 s where the MacBook read 10 to 20 s: the same 5 s download, a 15x slower load,
// because it draws WebGL in SwiftShader (the MacBook in SwiftShader read the same boot 64.9 s, in Metal 19.9 s).
const reference = readBootReference();
const SWIFTSHADER = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)';

test('the reference is the MacBook the cap was set on, its probe read in both browsers', () => {
  expect(reference.host).toMatch(/MacBook/u);
  expect(reference.probeMs.webkit).toBeGreaterThan(0);
  expect(reference.probeMs.chromium).toBeGreaterThan(0);
});

test('a software-drawn host is refused, whatever its CPU; a GPU host is read', () => {
  for (const gpu of [SWIFTSHADER, 'llvmpipe (LLVM 19.1.1, 256 bits)', 'Google SwiftShader', 'no webgl2', 'Apple Paravirtual device']) {
    expect(softwareGpu(gpu), gpu).toBe(true);
    expect(hostVerdict({browser: 'webkit', throttle: 1, gpu, probeMs: reference.probeMs.webkit}, reference).ok).toBe(false);
  }
  for (const gpu of ['Apple GPU', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)']) {
    expect(softwareGpu(gpu), gpu).toBe(false);
    expect(hostVerdict({browser: 'webkit', throttle: 1, gpu, probeMs: reference.probeMs.webkit, platform: 'darwin'}, reference).ok).toBe(true);
  }
});

test('Chromium is slowed to the reference phone CPU, not 4x whatever runner it got', () => {
  const ms = reference.probeMs.chromium;
  expect(calibratedThrottle(4, ms, ms)).toBe(4);
  expect(calibratedThrottle(4, ms * 2, ms)).toBe(2);
  expect(calibratedThrottle(4, ms * 8, ms)).toBe(1);
  expect(calibratedThrottle(1, ms * 2, ms)).toBe(1);
  expect(() => calibratedThrottle(4, 0, ms)).toThrow(/no probe/u);
  const gpu = 'Apple GPU';
  expect(hostVerdict({browser: 'chromium', throttle: 4, gpu, probeMs: ms * 4}, reference).ok).toBe(true);
  // a host so slow the throttle bottoms out at 1 still reads slower than the phone: refused, not blamed on a pusher
  expect(hostVerdict({browser: 'chromium', throttle: 4, gpu, probeMs: Math.round(ms * 4 * (1 + CHROMIUM_SPREAD + 0.1))}, reference).ok).toBe(false);
  expect(hostVerdict({browser: 'webkit', throttle: 1, gpu, probeMs: Math.round(reference.probeMs.webkit * (WEBKIT_SLOWEST + 0.2))}, reference).ok).toBe(false);
});

test('a run that read its host carries it on each measure', () => {
  const {measures} = bootMeasures([{visit: 'first', ready: true, card: card(12000), gpu: 'Apple GPU', rate: 2.5, probe: {ms: 40}}],
    {zone: 'pine-hollow', profile: 'phone', pin: undefined, timeout: 180000});
  expect(measures['boot/phone/pine-hollow/first']?.host).toEqual({gpu: 'Apple GPU', probeMs: 40, rate: 2.5});
});

test('a host that is no phone reads boot/hosted, with CI\'s own caps (meta PLAY-IN-30S D2); the phone keys keep 30 s', () => {
  expect(bootProfile('webkit', 1, true)).toBe('hosted');
  expect(bootProfile('chromium', 4, true)).toBe('hosted-cpu4');
  // TP20 (meta PLAY-IN-30S D2): CI's ubuntu boot job reads Pine's first visit against 90 s and its return against 60 s; another zone has no cap
  for (const key of ['boot/hosted/pine-hollow/first', 'boot/hosted-cpu4/pine-hollow/first']) expect(capFor(caps, key)).toMatchObject({hard: 90000, unit: 'ms', kind: 'noisy', decision: 'meta PLAY-IN-30S D2'});
  expect(capFor(caps, 'boot/hosted/pine-hollow/return')).toMatchObject({hard: 60000, unit: 'ms', kind: 'noisy', decision: 'meta PLAY-IN-30S D2'});
  expect(capFor(caps, 'boot/hosted/nalati-grasslands/first')).toMatchObject({hard: null, unit: 'ms'});
  const judge = (key: string, ms: number) => verdict({measure: ms, baseline: null, hard: capFor(caps, key)?.hard, contentKey: 'pine-hollow@x', kind: 'noisy'}).status;
  expect(judge('boot/hosted/pine-hollow/first', 86000)).toBe('raised');
  expect(judge('boot/hosted/pine-hollow/first', 90001)).toBe('over-hard');
  expect(judge('boot/hosted/pine-hollow/return', 53000)).toBe('raised');
  expect(judge('boot/hosted/pine-hollow/return', 60001)).toBe('over-hard');
  expect(judge('boot/hosted-cpu4/pine-hollow/first', 90001)).toBe('over-hard');
  for (const key of ['boot/phone/pine-hollow/first', 'boot/phone-cpu4/pine-hollow/first']) expect(capFor(caps, key)?.hard).toBe(30000);
  const play30 = readFileSync('src/scripts/loading-flow/play30.mjs', 'utf8');
  expect(play30).toContain("bootProfile(o.browser ?? 'webkit', Number(o.throttle), hosted)");
});

test('budgets.yml reads Pine\'s boot in its own job, with its host, and fails a run whose boot went unread', () => {
  const text = readFileSync('.github/workflows/budgets.yml', 'utf8');
  const boot = text.slice(text.indexOf('\n  boot:\n'), text.indexOf('\n  budgets:\n')), budgets = text.slice(text.indexOf('\n  budgets:\n'));
  expect(boot).toMatch(/runs-on: \$\{\{ inputs\.boot_runner \|\| '[a-z0-9-]+' \}\}/u);
  expect(boot).toContain('play30.mjs --preview tmp/memory-ledger/preview --visits first,return --measures tmp/budgets/boot-webkit.json');
  expect(boot).toContain('play30.mjs --preview tmp/memory-ledger/preview --browser chromium --throttle 4 --visits first --measures tmp/budgets/boot-cpu4.json');
  expect(boot).not.toContain('--no-host-check');
  expect(budgets).toMatch(/needs: boot\n/u);
  expect(budgets).not.toContain('play30.mjs --preview');
  expect(budgets).toContain('name: budgets-boot');
  expect(budgets).toContain('::error title=Boot not measured::');
  expect(budgets).toMatch(/BOOT_UNREAD:-\}" == 1 \]\]; then status=1/u);
});

// TP20 (meta PLAY-IN-30S D2): the MacBook reads the phone's 30 s cap once per release, on the release's client, and logs one RED budget
// receipt per phone key over it; under the cap it logs nothing. It never holds the release.
const reads = {'boot/phone/pine-hollow/first': {value: 9812}, 'boot/phone/pine-hollow/return': {value: 6204}, 'boot/phone-cpu4/pine-hollow/first': {value: 18301}};

test('the release boot read logs no receipt under the cap, and one per phone key over it', () => {
  expect(phoneBootReds(reads, caps, {tag: 'v0.1.107'})).toEqual([]);
  expect(phoneBootReds({...reads, 'boot/phone/pine-hollow/return': {value: 31250}}, caps, {tag: 'v0.1.107', ci: 46488586224})).toEqual([
    'RED budget boot/phone/pine-hollow/return over-hard: 31,250 ms, over its 30,000 ms hard cap (J546) release v0.1.107 client ci 46488586224']);
  const forced = phoneBootReds(reads, caps, {tag: 'v0.1.107', cap: 1});
  expect(forced).toEqual([
    'RED budget boot/phone/pine-hollow/first over-hard: 9,812 ms, over its 1 ms hard cap (forced cap) release v0.1.107',
    'RED budget boot/phone/pine-hollow/return over-hard: 6,204 ms, over its 1 ms hard cap (forced cap) release v0.1.107',
    'RED budget boot/phone-cpu4/pine-hollow/first over-hard: 18,301 ms, over its 1 ms hard cap (forced cap) release v0.1.107']);
  // CI's hosted keys are judged by budgets.yml against their own caps, never by the release read
  expect(phoneBootReds({'boot/hosted/pine-hollow/first': {value: 99000}}, caps, {tag: 'v0.1.107', cap: 1})).toEqual([]);
  expect(hostedKeys({...reads, 'boot/hosted-cpu4/pine-hollow/first': {value: 51335}})).toEqual(['boot/hosted-cpu4/pine-hollow/first']);
  expect(() => phoneBootReds(reads, caps, {tag: 'main'})).toThrow(/no release tag/u);
  // a receipt line under 200 characters, as the log's other lanes write it (meta RULES §8)
  const line = receiptLine('sonnet-rel', forced[2] ?? '', new Date('2026-11-30T19:05:00Z'));
  expect(line).toBe(`19:05 UTC sonnet-rel ${forced[2]}\n`);
  expect(line.length).toBeLessThan(200);
});

test('the release train reads the phone boot on the MacBook once per release, detached, on its cut\'s main CI client', () => {
  const train = readFileSync('src/scripts/release-train.ts', 'utf8');
  const prepared = train.indexOf('prepared at ${build.slice(0, 10)}'), boot = train.indexOf("'src/scripts/loading-flow/release-boot.mjs'");
  expect(prepared).toBeGreaterThan(0);
  expect(boot).toBeGreaterThan(prepared);
  expect(boot).toBeLessThan(train.indexOf('Exact release CI was not listed'));
  const launch = train.slice(boot - 400, boot + 400);
  expect(launch).toContain("'--ci', String(source.databaseId)");
  expect(launch).toContain('detached: true');
  expect(launch).toContain('.unref()');
  expect(launch).not.toMatch(/await /u);
  expect(readFileSync('docs/server-release.md', 'utf8')).toContain('release-boot.mjs');
});

// Budgets run 47953887299: an ubuntu runner's WebKit named its software renderer "Apple GPU" and ran the probe 1.40x the
// reference, so its 50 s Pine boot was judged against the phone's 30 s cap. WebKit off macOS is never a phone's read.
test('WebKit off macOS is no phone, whatever GPU name it gives', () => {
  for (const platform of ['linux', 'win32']) {
    const verdict = hostVerdict({browser: 'webkit', throttle: 1, gpu: 'Apple GPU', probeMs: reference.probeMs.webkit, platform}, reference);
    expect(verdict.ok, platform).toBe(false);
    expect(verdict.why).toContain(platform);
  }
});
