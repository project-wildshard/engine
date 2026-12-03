// @vitest-environment happy-dom
// meta QA 2026-12-01 row 14 (found by an agent, lane opus-pine-race2, 12-03, staging v0.1.119): B is Pine Hollow's crossbow
// Bolts key (its loadout's `crossbow.bolts` context) and voice chat's talk key (`voice.talk` in onFoot), and voice reads its
// key from the page, not the input stack, so one press both cycled the bolts and opened the mic ("No microphone was found").
// One key does one thing: while a live binding other than voice's takes the talk key, voice ignores it; with the crossbow down
// B is voice's again. The contexts here are tiny made-up copies of those two (no zone data).
import { afterEach, beforeEach, expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { InputService } from '@wildshard/engine/input/InputService';
import type { NetClient } from '@wildshard/engine/net/client';
import { lendVoiceKeyOwner, VOICE_TALK } from '@wildshard/engine/ui/voiceSettings';
import { chatLines } from './chatLines';
import type { VoiceChat, VoicePeer } from './voice';
import { voiceUi } from './voiceUi';

const owners: Scope[] = [];
const marks = document.documentElement.dataset;
beforeEach(() => { marks['wsState'] = 'play'; });
afterEach(() => { for (const owner of owners.splice(0)) owner.dispose(); document.body.replaceChildren(); delete marks['wsState']; });

/** The game's input with voice's B and a crossbow whose Bolts is B, lent to the real voice controls as the game lends it. */
function crossbowAndVoice(): { held: (on: boolean) => void; cycles: () => number; presses: () => number } {
  const scope = new Scope('voice-bolt-key'); owners.push(scope);
  const input = new InputService(() => 10);
  input.register({ id: 'onFoot', actions: [VOICE_TALK], keys: { [VOICE_TALK]: ['KeyB'] } }, scope);
  let up = true, cycles = 0, presses = 0;
  input.register({ id: 'crossbow.bolts', actions: ['bolt.cycle'], keys: { 'bolt.cycle': ['KeyB'] }, enabled: () => up }, scope);
  input.install(scope);
  input.push('onFoot', scope); input.push('crossbow.bolts', scope);
  input.bind('bolt.cycle', () => { cycles++; }, scope, () => up);
  scope.onDispose(lendVoiceKeyOwner(code => input.ownsOther(code, VOICE_TALK)));
  const client = { welcome: { handle: 1 }, onChat: () => () => undefined, say: () => undefined, report: () => undefined } as unknown as NetClient;
  const voice = { state: 'off', speaking: false, level: 0, roster: new Map<string, VoicePeer>(), unreachable: [], mode: 'toggle', sending: false,
    onChange: () => () => undefined, toggle: () => undefined, press: () => { presses++; }, release: () => undefined, mute: () => undefined };
  voiceUi(scope, voice as unknown as VoiceChat, chatLines(scope, client));
  return { held: on => { up = on; }, cycles: () => cycles, presses: () => presses };
}
function pressB(): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', key: 'b', bubbles: true }));
  document.body.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyB', key: 'b', bubbles: true }));
}

test('QA 12-01 row 14: a bolt-cycle press with the crossbow up cycles the bolts and opens no voice', () => {
  const game = crossbowAndVoice();
  pressB();
  expect(game.cycles(), 'B cycled the bolts').toBe(1);
  expect(game.presses(), 'and voice ignored it').toBe(0);
});

test('QA 12-01 row 14: with the crossbow down, B is voice\'s talk key again and cycles nothing', () => {
  const game = crossbowAndVoice();
  game.held(false);
  pressB();
  expect(game.cycles()).toBe(0);
  expect(game.presses()).toBe(1);
  game.held(true);
  pressB();
  expect([game.cycles(), game.presses()]).toEqual([1, 1]);
});
