import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { AudioData } from '@wildshard/format/audio';
import { installPageCues } from './runtimeAudio';

// HOST-AUDIT HA16 (w1-pine): a shard whose audio declares no gameplay cues still routes its audio-bus cues, so a view
// program's sounds play on the page's own bank. Only the voices its routes name are bound: a binding whose owner the
// page does not lend never refuses the page.
const rows = {
  routing: [{ id: 'cue.flock.call', bus: 'audio', when: [], actions: [{ voice: 'flock.call', when: [], defaults: {}, delay: null }] },
    { id: 'cue.sword.swing', bus: 'combat', when: [], actions: [{ voice: 'sword.swing', when: [], defaults: {}, delay: null }] }],
  voiceBindings: [{ id: 'flock.call', owner: 'sfx', method: 'call', args: [{ kind: 'field', field: 'gain', fallback: 1 }], when: [] },
    { id: 'sword.swing', owner: 'melee', method: 'swing', args: [], when: [] }],
} as unknown as Pick<AudioData, 'routing' | 'voiceBindings'>;

test('a page with no gameplay cues routes its audio-bus cues on its own bank', () => {
  const played: unknown[] = [], scope = new Scope('page-cues');
  let router: ((id: string, opts: object) => boolean) | undefined;
  const sfx = { call: (gain: number): undefined => { played.push(gain); return undefined; } };
  installPageCues({ installCues: (cue: (id: string, opts: object) => boolean) => { router = cue; } }, rows, { sfx }, scope);
  if (router === undefined) throw new Error('No cue router installed');
  expect(router('cue.flock.call', { gain: 0.5 })).toBe(true);
  expect(played).toEqual([0.5]);
  expect(router('cue.sword.swing', {}), 'a combat-bus cue is not the page\'s').toBe(false);
  scope.dispose();
});
