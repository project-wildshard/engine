import type { Scope } from '../app/scope';
import type { AttributeSet, CueId } from './effects/types';
import type { CombatTag } from './pipeline';
import type { HitStopProfile } from '../../../client/engine/combat/cues';
import type { Events } from '../events/events';
import type { EquipmentPickupSpec } from '../../../server/engine/combat/EquipmentPickup';

interface RangedFeelProfile {
  kick: { body: number; head: number; kill: number; side: number; killSide: number };
  trauma: { kill: number; head: number; killKinds: readonly string[]; headKinds: readonly string[] };
}



/** Hosts declare their slot, icon and touch-layout vocabularies without importing content into simulation. */
// oxlint-disable-next-line typescript/no-empty-object-type, typescript/no-empty-interface -- Host extension point populated by declaration merging.
export interface EquipmentSlotMap {}
// oxlint-disable-next-line typescript/no-empty-object-type, typescript/no-empty-interface -- Host extension point populated by declaration merging.
export interface EquipmentIconMap {}
export interface EquipmentTouchMap { melee: true; bow: true; ranged: true }
export type WeaponId = keyof EquipmentSlotMap;
export type EquipmentIcon = keyof EquipmentIconMap;
export type ToolId = `tool.${string}`;
export type EquipmentId = `weapon.${string}` | ToolId;
export interface WeaponUi {
  name: string; icon: EquipmentIcon;
  /** Magazine readouts offer touch reload; quivers keep their passive ammo chip. */
  ammo?: { label: string; segments: number; magazine?: boolean; kind?: ItemAmmoKind; bagLabel?: string; bagLabelFor?: string };
  inputContext?: string;
  /** Deprecated by HOST-AUDIT HA14: a row says its `verbs`; read through `touchModeOf`, which falls back to them. */
  touch?: keyof EquipmentTouchMap;
  /** HOST-AUDIT HA14: the item's thumb buttons, the primary first; a row without them draws its touch mode's */
  verbs?: readonly ItemTouchVerb[];
  lockOn: boolean; melee: boolean; tracers: boolean;
  /** The existing 24px swap glyph and short label; menu icons use the shared 64px icon library. */
  swapIcon: string; swapName?: string;
  huntersEye?: boolean;
}
/** HOST-AUDIT HA14 (G7): how an item row says it loads: one drawn from a pool per shot, one shot at a time, a magazine. */
export type ItemAmmoKind = 'draw' | 'single' | 'magazine';
/** HOST-AUDIT HA14: one thumb button an item row declares: its action, how it reads a press, its label and icon. */
export interface ItemTouchVerb { readonly action: string; readonly press: 'tap' | 'hold' | 'toggle' | 'draw' | 'charge'; readonly label?: string; readonly icon?: string }
/** What a held weapon loads, for the HUD's status words: a quiver's arrows, a spanned single shot's bolts, or rounds. */
export type AmmoKind = 'arrow' | 'bolt' | 'round';
const DECLARED_AMMO: Readonly<Record<ItemAmmoKind, AmmoKind>> = { draw: 'arrow', single: 'bolt', magazine: 'round' };
/**
 * HOST-AUDIT HA3 (G7): the ammo kind, read from the item row and never from its label. HA14: the row's `ammo.kind` when
 * it says one; else its legacy touch mode: a bow draws from a quiver, a ranged row with no magazine spans one shot at a
 * time, anything else loads rounds. Null with no ammo row.
 */
export function ammoKindOf(ui: Pick<WeaponUi, 'touch' | 'ammo' | 'verbs'>): AmmoKind | null {
  if (ui.ammo === undefined) return null;
  if (ui.ammo.kind !== undefined) return DECLARED_AMMO[ui.ammo.kind];
  const touch = touchModeOf(ui);
  if (touch === 'bow') return 'arrow';
  return touch === 'ranged' && ui.ammo.magazine !== true ? 'bolt' : 'round';
}
/**
 * HOST-AUDIT HA14: the touch layout a held row takes. Its legacy `touch` while it has one; else what its verbs press, the
 * format's legacy verbs read backwards: a drawn attack is a bow, a charged heavy a melee weapon, a charged aim a throw,
 * and any other a ranged weapon. A row with neither is a melee one (the unarmed layout).
 */
export function touchModeOf(ui: Pick<WeaponUi, 'touch' | 'verbs'>): keyof EquipmentTouchMap {
  if (ui.touch !== undefined) return ui.touch;
  const verbs = ui.verbs ?? [], press = (action: string): ItemTouchVerb['press'] | undefined => verbs.find(verb => verb.action === action)?.press;
  if (verbs.length === 0 || press('heavy') !== undefined) return 'melee';
  if (press('attack') === 'draw') return 'bow';
  // the game layer merges its throwing layout into the map (equipmentTypes.merge.d.ts); this layer cannot name it
  if (press('aim') === 'charge') return 'throwing' as keyof EquipmentTouchMap;
  return 'ranged';
}
export interface EquipmentMeta { name: string; icon: EquipmentIcon; blurb: string; category: string }
/** a weapon's sound cues: fire, reload, impact, and the optional dry, hit, heavy and charge cues */
export interface EquipmentCues { fire: CueId; reload: CueId; impact: CueId; dry?: CueId; hit?: CueId; heavy?: CueId; charge?: Readonly<Record<string, CueId>> }
/** FORMAT-PRUNE FP22b/FP22e: a weapon's runtime id is its item, `declared.<item id>`: saves, skins and ammunition key by
 *  it. The closed engine-native names are gone; an old save keyed by one moves on load (FP22c's save bridge). */
export function weaponIdOf(row: Readonly<{ id: string }>): WeaponId {
  return `declared.${row.id}` as WeaponId;
}
export interface EquipmentRow { pickup?: EquipmentPickupSpec; rangedFeel?: RangedFeelProfile; cues?: EquipmentCues; hitStop?: HitStopProfile; tags?: readonly CombatTag[]; id: EquipmentId; ui: WeaponUi; meta: EquipmentMeta }
export interface EquipmentBlock { dispose: () => void }
export type BlockSet = Partial<Record<'vm' | 'aim' | 'ads' | 'melee' | 'projectile' | 'hitStop' | 'ammo' | 'brass', EquipmentBlock>>;
/** The scope is sufficient for the legacy families; block/input/combat ports expand as their migration rows land. */
export interface EquipContext { scope: Scope; events?: Events }

export abstract class Equipment {
  readonly attributes: AttributeSet = {};
  effectTags: readonly CombatTag[] = [];
  abstract readonly id: keyof (EquipmentSlotMap & Record<ToolId, true>);
  abstract holster: number;
  abstract enabled: boolean;
  protected readonly blocks: BlockSet = {};
  private owner: Scope | undefined;
  protected equipEvents: Events | undefined;
  row: EquipmentRow;
  constructor(row: EquipmentRow) { this.row = row; }
  get meta(): EquipmentMeta { return this.row.meta; }
  get name(): string { return this.row.ui.name; }
  install(ctx: EquipContext): void {
    if (this.owner) throw new Error(`Equipment ${this.row.id} is already installed`);
    this.owner = ctx.scope;
    this.equipEvents = ctx.events;
    ctx.scope.onDispose(() => { this.enabled = false; for (const block of Object.values(this.blocks)) block.dispose(); });
  }
  abstract update(dt: number, t: number): void;
  dispose(): void { this.owner?.dispose(); }
}
