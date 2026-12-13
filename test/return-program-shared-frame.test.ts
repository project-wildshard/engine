import { expect, test } from 'vitest';
import { parse } from 'valibot';
import { Rng } from '@wildshard/format/seededRng';
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { Scope } from '../src/shared/engine/app/scope';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { sdkBuiltJson } from './fixtures/sdk-built/snapshots';

// HOST-AUDIT HA18: a brain's program row is stood from its frame alone (`brainProgramRow`), so when a brain folds into a
// module another program already declares, the two rows name the same module and the same names but not the same id,
// aliases or params. One module is one instance a scope: the brain joins the one already there when the frame (the
// module and its v2 names) is the same, stands it when none is, and is refused when the frame differs. Two full
// declarations of one module that disagree are still refused.
const parsed = parse(ReturnProgramSchema, sdkBuiltJson('sdk-return-group.json'));
if (parsed.v2 === undefined) throw new Error('Missing v2 descriptor');
const declared = { ...parsed, script: parsed.script as Readonly<Record<string, unknown>>, v2: parsed.v2 };
/** The same module and names, stood as a brain stands its row: its own id, binding, aliases and params. */
const framed = structuredClone(declared);
framed.script = { ...framed.script, id: 'brain.fixture', binding: { encounter: 'brain.fixture' },
  fields: { field0: 'value' }, signals: { signal0: 'run' }, channels: { channel0: 'out' }, params: {} };
const host = (scope: Scope): Parameters<typeof ReturnProgram.framed>[0] => ({ scope, groundHeightAt: () => 0 }) as unknown as Parameters<typeof ReturnProgram.framed>[0];

test('HA18: a brain joins the module\'s one instance when its frame is the same', () => {
  const owner = new Scope('shared-frame.join');
  try {
    const program = ReturnProgram.page(declared, owner);
    expect(ReturnProgram.framed(host(owner), framed), 'the instance already there').toBe(program);
    const random = new Rng(7), oracle = new Rng(7);
    expect(ReturnProgram.framed(host(owner), framed).project('run', { value: 2 }, random)).toStrictEqual({ out: 2 + oracle.next() });
    expect(ReturnProgram.page(declared, owner), 'the full declaration still holds it').toBe(program);
  } finally { owner.dispose(); }
});

test('HA18: a brain standing the module first leaves it to the first full declaration of the same frame', () => {
  const owner = new Scope('shared-frame.first');
  try {
    const program = ReturnProgram.framed(host(owner), framed);
    expect(ReturnProgram.page(declared, owner), 'claimed, one instance').toBe(program);
    const other = structuredClone(declared); other.script = { ...other.script, id: 'fixture.conflict' };
    expect(() => ReturnProgram.page(other, owner), 'and then held to it').toThrow('Shared return declaration changed');
    expect(() => { ReturnProgram.preflight(other, owner); }).toThrow('Shared return declaration changed');
    expect(ReturnProgram.framed(host(owner), framed)).toBe(program);
  } finally { owner.dispose(); }
});

test('HA18: a brain whose frame differs from the module\'s is refused', () => {
  const owner = new Scope('shared-frame.refuse');
  try {
    ReturnProgram.page(declared, owner);
    const channel = structuredClone(framed); channel.script = { ...channel.script, channels: { channel0: 'other' } }; channel.v2 = { ...channel.v2, channels: ['other'] };
    expect(() => ReturnProgram.framed(host(owner), channel), 'another channel').toThrow('Shared return declaration changed');
    const field = structuredClone(framed); field.script = { ...field.script, fields: { field0: 'worth' } }; field.v2 = { ...field.v2, fields: ['worth'] };
    expect(() => ReturnProgram.framed(host(owner), field), 'another field').toThrow('Shared return declaration changed');
    // two full declarations of one module, the same frame and another id: still refused
    const other = structuredClone(declared); other.script = { ...other.script, id: 'fixture.conflict' };
    expect(() => ReturnProgram.page(other, owner)).toThrow('Shared return declaration changed');
  } finally { owner.dispose(); }
});

test('HA18: a brain meets a preflighted module by its frame', () => {
  const owner = new Scope('shared-frame.preflight');
  try {
    ReturnProgram.preflight(declared, owner);
    const program = ReturnProgram.framed(host(owner), framed);
    expect(ReturnProgram.page(declared, owner), 'the preflight\'s declaration holds the instance').toBe(program);
  } finally { owner.dispose(); }
});
