// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import type { ShardContext } from '../shard/context';
import { installSensesView } from './sensesView';

// HOST-AUDIT HA20 (format 0.102 `crouchDisc`): the touch crouch disc the 0.101 pin's schema refused. A press flips the
// same latch the crouch toggle reads, the disc is lit while latched, and its glyph goes in as text, never markup.
type Answer = (request: { want: boolean; via: 'toggle' | 'hold' }) => { allowed: boolean; latched: boolean };
type DiscOptions = Parameters<ShardContext['hud']['disc']>[0];
const cover = [{ id: 'tall', kind: 'field', tags: [], notice: 0, crouch: true, still: false, worldField: { id: 'grass', channel: 0, min: 0.5 } }];

function page() {
  const answers: Answer[] = [], discs: { element: HTMLElement; opts: DiscOptions }[] = [];
  const ctx = {
    answer: (_name: string, fn: Answer) => { answers.push(fn); },
    hud: { disc: (opts: DiscOptions) => { const element = document.createElement('button'); discs.push({ element, opts }); return element; } },
  } as unknown as Parameters<typeof installSensesView>[0];
  return { ctx, answers, discs };
}

test('a crouchDisc row draws a disc whose press flips the crouch latch, lit while latched', () => {
  const { ctx, answers, discs } = page();
  expect(installSensesView(ctx, { version: 1, cover, ambush: { damage: 2, crit: 0 }, crouchDisc: { icon: '<b>C</b>', label: 'Crouch' } })).toBe(true);
  const [answer] = answers, [disc] = discs;
  if (answer === undefined || disc === undefined) throw new Error('No crouch answer or disc');
  expect(disc.opts.label).toBe('Crouch');
  expect(disc.opts.icon, 'the platform icon slot takes no shard text').toBe('');
  expect(disc.element.textContent, 'the glyph is text').toBe('<b>C</b>');
  expect(disc.element.querySelector('b'), 'never markup').toBeNull();
  expect(disc.element.classList.contains('show')).toBe(true);
  expect(disc.element.classList.contains('on')).toBe(false);
  disc.opts.press?.();
  expect(disc.element.classList.contains('on'), 'lit once pressed').toBe(true);
  expect(answer({ want: true, via: 'hold' }), 'the press latched the crouch the toggle reads').toEqual({ allowed: true, latched: true });
  expect(answer({ want: true, via: 'toggle' }), 'a key press unlatches it').toEqual({ allowed: false, latched: false });
  expect(disc.element.classList.contains('on'), 'and the disc goes dark').toBe(false);
});

test('a crouchDisc needs a crouch to read, and no hud draws no disc', () => {
  const bare = page();
  expect(() => installSensesView(bare.ctx, { version: 1, ambush: { damage: 2, crit: 0 }, crouchDisc: { icon: 'C', label: 'Crouch' } }),
    'the pinned schema refuses a disc with nothing that reads a crouch').toThrow();
  const headless = page();
  const { hud: _hud, ...noHud } = headless.ctx as { hud?: unknown; answer: unknown };
  expect(installSensesView(noHud as Parameters<typeof installSensesView>[0], { version: 1, cover, ambush: { damage: 2, crit: 0 }, crouchDisc: { icon: 'C', label: 'Crouch' } })).toBe(true);
  expect(headless.discs).toEqual([]);
});
