// meta QA 12-01 row 7: a page reads a quest host's talks itself, so the server ran their steps only when it heard the talk
// end. The page's talk now says so when it finishes (after the flags it raised, before its own completion call), and not when
// the player walks off mid-talk. The server half, from the miller's talk to his payment: net-pine-talk-steps.
import { expect, test } from 'vitest';
import { Group, Vector3 } from 'three';
import { DialogueClock } from '../src/shared/engine/quest/dialogueClock';
import { Flags } from '../src/shared/engine/world/interact/flags';
import { installDeclaredNpcTalks, type PosedQuestTalkFigure } from '../src/client/game/ui/scriptViews';
import type { DialogueBox } from '../src/client/engine/quest/view/ui';
import type { Interactable } from '../src/shared/engine/world/interact/types';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';

const { shardfile } = await loadHeadlessFolder(builtFolder('pine-hollow'));

/** The page's talk box, with the player's last press in the test's hand. */
function box(): { dialogue: DialogueBox; read: () => void; open: () => boolean } {
  let finish: (() => void) | null = null;
  const clock = new DialogueClock();
  const dialogue = { get isOpen() { return finish !== null; }, readingClock: clock,
    open: (_name: string, _lines: string[], done: () => void) => { finish = done; },
    advance: () => undefined, close: () => { finish = null; } };
  return { dialogue: dialogue as unknown as DialogueBox, open: () => finish !== null,
    read: () => { const done = finish; finish = null; done?.(); } };
}

test('a page\'s talk says it finished after the flags it raised, and not when the player walks off', () => {
  const flags = new Flags('pine-talk-finished', false), said: string[] = [], { dialogue, read, open } = box();
  flags.onChange((flag, on) => { if (on) said.push(flag); });
  const figure = (at: { x: number; y: number; z: number }): PosedQuestTalkFigure => ({ group: new Group(), talking: false,
    collider: { x: at.x, z: at.z, hw: 0.3, hd: 0.3, rot: 0, yTop: at.y + 1.8, yBottom: at.y }, talkPoint: new Vector3(at.x, at.y + 1.6, at.z),
    update: () => undefined, lod: () => undefined });
  const posed = { kind: 'posed' as const, create: figure, bark: () => undefined };
  const people = installDeclaredNpcTalks(shardfile, { flags, dialogue: () => dialogue, scene: new Group(), registry: { add: piece => piece },
    prompts: [] as Interactable[], groundAt: () => 0, figures: new Map([['ranger', posed], ['miller', posed], ['trader', posed]]),
    calls: new Map([['pay-miller', () => { said.push('call:pay-miller'); }], ['trade', () => { said.push('call:trade'); }]]),
    finished: speaker => { said.push(`finished:${speaker}`); } });
  const miller = people.find(person => person.kind === 'miller');
  if (miller === undefined) throw new Error('Missing the miller');
  flags.set('errand:done'); said.length = 0;
  miller.prompt.onInteract();
  expect(open()).toBe(true);
  miller.update(0.1, 0, new Vector3(miller.prompt.position.x + 60, 0, miller.prompt.position.z)); // walks off mid-talk
  expect(open()).toBe(false);
  expect(said).toEqual([]);
  miller.prompt.onInteract();
  read();
  expect(said).toEqual(['errand:thanked', 'finished:miller', 'call:pay-miller']);
});
