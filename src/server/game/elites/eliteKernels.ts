import * as v from 'valibot';
import { isJsonData } from '@wildshard/format/json';
import { HandleIdSchema } from '@wildshard/format/sceneRefs';
import { Scope } from '@wildshard/engine/app/scope';
import type { SimHost } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { TerrainField } from '@wildshard/engine/level/data';
import type { V2EnvironmentColumns } from '@wildshard/engine/script/observationColumnsV2';
import { readPouncerSpec, readHowlerSpec, type PouncerContext, type PouncerLedge } from '@wildshard/engine/ai/stalker';
import type { PackBrain } from '@wildshard/engine/ai/pack';
import { StrikeRunner, type StrikeSpec } from '@wildshard/engine/ai/strikes';
import { eliteBrainLoan, howlerBrainController, pouncerBrainController, type EliteBrainController, type EliteBrainLoan } from './eliteBrain';

const finite = v.pipe(v.number(), v.finite()), handle = HandleIdSchema;
const rowSchema: v.GenericSchema<NativeEliteKernelPayloadInput, NativeEliteKernelPayload> = v.strictObject({
  id: handle, profile: v.variant('pattern', [
    v.strictObject({ pattern: v.literal('pouncer'), spec: v.unknown() }),
    v.strictObject({ pattern: v.literal('howler'), spec: v.unknown() }),
  ]), lair: v.strictObject({ x: finite, z: finite }), awareRadius: v.pipe(finite, v.minValue(0)),
  contacts: v.pipe(v.array(v.strictObject({ amount: v.pipe(finite, v.minValue(0)), strike: handle })), v.maxLength(8)), fallbackStrike: handle,
  knockdown: v.strictObject({ speed: v.pipe(finite, v.minValue(0)), min: v.pipe(finite, v.minValue(0)), max: v.pipe(finite, v.minValue(0)), seconds: v.pipe(finite, v.minValue(0)) }),
});
/** Data chooses existing kernel profiles and ordered contact selections. */
export type NativeEliteKernelRow = v.InferInput<typeof rowSchema>;
/** The original member's fields; this binder creates no continuation owner. */
export interface NativeEliteKernelState { animal: AnimalSim | null; phase2: boolean; pack: PackBrain<AnimalSim> | null }
export interface NativeEliteKernelLoans {
  readonly scope: Scope; readonly host: SimHost;
  readonly lifecycle: { readonly signature: (id: string) => void };
  readonly contacts: StrikeRunner; readonly strikes: readonly StrikeSpec[];
  readonly terrain: Pick<TerrainField, 'heightAt'>; readonly environment: V2EnvironmentColumns;
  readonly ledges: readonly PouncerLedge[];
  readonly brains: Map<AnimalSim, { readonly think: (body: AnimalSim, context: PouncerContext<AnimalSim>) => void; readonly act: (body: AnimalSim) => void }>;
  /** HA18 (lane elites-2): the product's own elite brains, by elite id (a lent one, a test's, wins). */
  readonly eliteBrains?: (id: string) => (() => EliteBrainLoan) | undefined;
}
/** A roster member's controller: the native kernel, or (HA18, lane elites-2) its law run by an in-step brain. */
export type NativeEliteController = EliteBrainController;
function method<O extends object>(owner: O, key: keyof O): unknown { return owner[key]; }
function freezeRows<T>(value: T): T {
  if (typeof value === 'object' && value !== null) { for (const child of Object.values(value)) freezeRows(child); Object.freeze(value); }
  return value;
}
/** Renderer-free construction/registration of the original native kernels.
 * Population, lifecycle, physics, RNG, contact and save authorities stay lent;
 * rows supply no factories, property paths or service callbacks. */
export class NativeEliteKernels {
  private readonly rows;
  private readonly host; private readonly scope; private readonly lifecycle;
  private readonly contacts; private readonly strikeOwner; private readonly strikes; private readonly terrain; private readonly environment;
  private readonly ledges; private readonly brains;
  private readonly players; private readonly combat; private readonly rng;
  private readonly methods: readonly unknown[];
  private readonly loans: NativeEliteKernelLoans;
  private readonly created = new WeakMap<object, { readonly id: string; readonly state: NativeEliteKernelState }>();
  constructor(input: unknown, loans: NativeEliteKernelLoans) {
    this.loans = loans;
    if (!isJsonData(input)) throw new Error('Elite kernels require plain JSON rows');
    const rows = v.parse(v.pipe(v.array(rowSchema), v.minLength(1), v.maxLength(64)), input);
    this.rows = freezeRows(rows.map(row => ({ ...row, profile: row.profile.pattern === 'pouncer'
      ? { pattern: row.profile.pattern, spec: readPouncerSpec(row.profile.spec) }
      : { pattern: row.profile.pattern, spec: readHowlerSpec(row.profile.spec) } })));
    const { host, scope, lifecycle, contacts, strikes, terrain, environment, ledges, brains } = loans;
    if (rows.some(row => row.profile.pattern === 'pouncer') && ledges.length > 6) throw new RangeError('Pouncer ledge bound exceeded');
    this.host = host; this.scope = scope; this.lifecycle = lifecycle; this.contacts = contacts; this.strikeOwner = strikes; this.strikes = [...strikes];
    this.terrain = terrain; this.environment = environment; this.ledges = ledges; this.brains = brains;
    this.players = host.players; this.combat = host.combat; this.rng = host.rng;
    if (!(scope instanceof Scope) || !(contacts instanceof StrikeRunner) || !(brains instanceof Map) || scope !== host.scope
      || new Set(rows.map(row => row.id)).size !== rows.length || new Set(strikes.map(row => row.id)).size !== strikes.length
      || rows.some(row => row.knockdown.min > row.knockdown.max || new Set(row.contacts.map(contact => contact.amount)).size !== row.contacts.length
        || [...row.contacts.map(contact => contact.strike), row.fallbackStrike].some(name => !strikes.some(strike => strike.id === name)))) throw new Error('Invalid elite kernel owners or rows');
    this.methods = [method(contacts, 'contact'), method(terrain, 'heightAt'), method(environment, 'grassHeightAt'), method(lifecycle, 'signature'), method(this.combat, 'hit'), method(this.rng, 'stream'), method(brains, 'set')];
    if (this.methods.some(callable => typeof callable !== 'function')) throw new Error('Missing elite kernel operation');
    this.validate();
  }
  /** Same admitted immutable rows; reading them performs no owner query. */
  get declaredRows(): readonly NativeEliteKernelRow[] { return this.rows; }
  /** Check the complete construction/entered transaction before allocation. */
  validate(): void {
    const loans = this.loans, host = this.host;
    if (this.scope.disposed || this.scope.disposing || loans.scope !== this.scope || loans.host !== host || host.scope !== this.scope
      || loans.lifecycle !== this.lifecycle || loans.contacts !== this.contacts || loans.terrain !== this.terrain || loans.environment !== this.environment
      || loans.ledges !== this.ledges || loans.brains !== this.brains || loans.strikes !== this.strikeOwner || loans.strikes.length !== this.strikes.length || loans.strikes.some((row, i) => row !== this.strikes[i])
      || host.players !== this.players || host.combat !== this.combat || host.rng !== this.rng
      || [method(this.contacts, 'contact'), method(this.terrain, 'heightAt'), method(this.environment, 'grassHeightAt'), method(this.lifecycle, 'signature'), method(this.combat, 'hit'), method(this.rng, 'stream'), method(this.brains, 'set')]
        .some((callable, i) => callable !== this.methods[i])) throw new Error('Retired or replaced elite kernel owner');
  }
  /** Whether the controller is one this owner made (a native kernel or a brain). */
  owns(controller: object): boolean { return this.created.has(controller); }
  /** HA18 (lane elites-2): a member's controller, its brain when its product (or a test) names one, else its kernel. */
  member(id: string, state: NativeEliteKernelState): NativeEliteController {
    this.validate();
    const row = this.rows.find(candidate => candidate.id === id); if (row === undefined) throw new Error('Missing elite kernel row');
    const loan = eliteBrainLoan(id, this.loans.eliteBrains);
    if (loan !== undefined) {
      const pieces = { host: this.host, id, lair: row.lair, loan, state, contacts: this.contacts, strikes: this.strikes,
        heightAt: (x: number, z: number) => { this.validate(); return this.terrain.heightAt(x, z); }, signature: (name: string) => { this.validate(); this.lifecycle.signature(name); },
        brains: this.brains, live: () => { if (this.scope.disposed || this.scope.disposing) return false; this.validate(); return true; } };
      // HA18 (lane elites-3): a howler (Kokbori) reads the environment her kernel read
      const brained = row.profile.pattern === 'pouncer' ? pouncerBrainController(pieces)
        : howlerBrainController({ ...pieces, environment: () => { this.validate(); return this.environment; } });
      this.created.set(brained, { id, state }); return brained;
    }
    throw new Error(`Elite ${id} has no brain row (HA18: the native elite kernels are deleted)`);
  }
  /** Preserve the selected kernel's original phase transition at the core slot. */
  enterPhase2(id: string, controller: NativeEliteController, state: NativeEliteKernelState): void {
    this.validate(); const entry = this.created.get(controller), row = this.rows.find(candidate => candidate.id === id);
    if (entry?.id !== id || entry.state !== state || row === undefined) throw new Error('Foreign elite phase binding');
    controller.phase();
  }
  /** Pure original-controller admission for a surrounding whole-bank restore. */
  validateController(id: string, controller: NativeEliteController, state: NativeEliteKernelState): void {
    this.validate(); const entry = this.created.get(controller);
    if (entry?.id !== id || entry.state !== state) throw new Error('Foreign elite kernel binding');
  }
  bind(id: string, controller: NativeEliteController, state: NativeEliteKernelState, actor: AnimalSim): void {
    this.validateController(id, controller, state); const row = this.rows.find(candidate => candidate.id === id);
    if (row === undefined || state.animal !== actor || this.host.entities.get(actor.entityId) !== actor) throw new Error('Foreign elite kernel binding');
    controller.bind(actor);
  }
}

/** Complete admitted continuation, independent of validator implementation metadata. */
type NativeEliteKernelPayloadInput = NativeEliteKernelPayload;
interface NativeEliteKernelPayloadFields {
    id: string;
    profile: {
        pattern: "pouncer";
        spec: unknown;
    } | {
        pattern: "howler";
        spec: unknown;
    };
    lair: {
        x: number;
        z: number;
    };
    awareRadius: number;
    contacts: {
        amount: number;
        strike: string;
    }[];
    fallbackStrike: string;
    knockdown: {
        speed: number;
        min: number;
        max: number;
        seconds: number;
    };
}
type NativeEliteKernelPayload = { [Key in keyof NativeEliteKernelPayloadFields]: NativeEliteKernelPayloadFields[Key] };
