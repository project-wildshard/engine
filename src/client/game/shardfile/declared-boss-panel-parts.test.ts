// @vitest-environment happy-dom
// HOST-AUDIT HA19: a declared boss panel may show no card lines and no phase captions, hold no weapons through its
// intro, and say its fight's two moments on the page: `summoned` (armed from dormant by a quest) and `won`, each a cue
// (toast, sting, combat score) the page's port plays. A moment is heard only as it happens in view, never off a row that
// just arrived. A panel that says none of it draws as before.
import { afterEach, expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { SystemSpec } from '@wildshard/engine/app/systems';
import type { BossPanelCue } from '@wildshard/engine/ui/declared';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { EncounterRow } from '../boss/barFeed';
import { installDeclaredHud } from './declaredHud';

const panel = { kind: 'bossPanel', id: 'wyrm.panel', encounter: 'wyrm', name: 'The Wyrm', title: 'Of the dunes', retry: 'Again' };
const quiet = { ...panel, title: '', retry: '', captions: false, lock: false,
  on: { summoned: { toast: 'The sand boils', combat: 1 }, won: { toast: 'The Wyrm sinks', sting: 'chunk' } } };
const sourceOf = (row: object): Shardfile => ({
  ui: [row], state: { shared: [], player: [] },
  encounters: [{ id: 'wyrm', phases: [{ at: 1, caption: 'I', name: 'one' }, { at: 0.5, caption: 'II', name: 'two' }] }],
} as unknown as Shardfile);
const row = (state: string, patch: Partial<EncounterRow> = {}): EncounterRow => ({ id: 'wyrm', kind: 'boss', state, hp: 1, phase: 0, shield: false, body: 0, skip: 0,
  banners: 0, signatures: 0, known: true, sleep: 0, reward: null, ...patch });

afterEach(() => { document.body.replaceChildren(); });

function mount(source: Shardfile): { readonly frame: (rows: readonly EncounterRow[]) => void; readonly shelf: HTMLElement; readonly locks: boolean[];
  readonly cues: BossPanelCue[]; readonly attempts: string[]; readonly scope: Scope } {
  const scope = new Scope('declared-boss-panel-parts'), shelf = document.createElement('div'), systems: SystemSpec[] = [];
  const locks: boolean[] = [], cues: BossPanelCue[] = [], attempts: string[] = [];
  let rows: readonly EncounterRow[] = [];
  document.body.append(shelf);
  installDeclaredHud(source, { hud: { pin: () => undefined, widget: () => undefined, relabel: () => () => undefined },
    bag: { tab: () => undefined, fragment: () => undefined }, bossRoot: shelf, scope, read: () => 0, system: spec => { systems.push(spec); },
    encounters: () => rows,
    boss: { lock: on => { locks.push(on); }, attempt: (_boss, outcome) => { attempts.push(outcome); }, died: () => undefined, cue: cue => { cues.push(cue); } } });
  return { shelf, locks, cues, attempts, scope, frame: next => { rows = next; for (const system of systems) system.run(1 / 60, 0); } };
}
const text = (shelf: HTMLElement): string => shelf.textContent;

test('HA19: a quiet panel shows no card lines or captions, holds no weapons, and says its summons and its win', () => {
  const { frame, shelf, locks, cues, attempts, scope } = mount(sourceOf(quiet));
  frame([row('dormant')]);
  frame([row('armed')]);
  expect(cues).toEqual([{ toast: 'The sand boils', combat: 1 }]);
  frame([row('intro')]);
  expect(locks).toEqual([]);
  expect(text(shelf)).toContain('The Wyrm');
  expect(text(shelf)).not.toContain('Of the dunes');
  frame([row('fight', { hp: 0.4, phase: 1 })]);
  expect(text(shelf)).not.toContain('II');
  frame([row('victory', { hp: 0 })]);
  expect(cues).toEqual([{ toast: 'The sand boils', combat: 1 }, { toast: 'The Wyrm sinks', sting: 'chunk' }]);
  expect(attempts).toEqual(['started', 'won']);
  scope.dispose();
});

test('HA19: a moment off a row that only just came into view is no news', () => {
  const { frame, cues, scope } = mount(sourceOf(quiet));
  frame([row('armed')]); // first seen armed: an old summons
  frame([]);
  frame([row('victory', { hp: 0 })]); // first seen won: an old win
  expect(cues).toEqual([]);
  scope.dispose();
});

test('HA19: a panel that says none of it holds weapons, shows its lines and captions, and plays no cue', () => {
  const { frame, shelf, locks, cues, scope } = mount(sourceOf(panel));
  frame([row('dormant')]);
  frame([row('armed')]);
  frame([row('intro')]);
  expect(locks).toEqual([true]);
  expect(text(shelf)).toContain('Of the dunes');
  frame([row('fight', { hp: 0.4, phase: 1 })]);
  expect(locks).toEqual([true, false]);
  expect(text(shelf)).toContain('II');
  frame([row('victory', { hp: 0 })]);
  expect(cues).toEqual([]);
  scope.dispose();
});
