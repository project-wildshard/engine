/**
 * HOST-AUDIT HA16: the timed harvest (format species `harvestTime`, 0.106). A body whose species gives its harvest a time
 * holds the player for `seconds` before the page asks for the drops: the weapon is stowed (shown again after, unless the
 * player is swimming), the shard's held tool (`held/equipment` `tool`, where the shard has one) is shown through the hold when `tool` is set, and
 * the body stays (`keep`) or fades once the drops are given, as an untimed harvest's does. One kneeling step sounds as the
 * hold starts, on the row's `step` surface (format 0.108) or the ground's. A species with no time harvests at once, through whatever harvest the page had before.
 *
 * Its choreography (a camera, cuts, sounds) is the shard's own view module: every entered page lends its view programs
 * the value source `harvest` (`viewPageValues.ts`): `active` (0 or 1), `elapsed` (seconds into the hold, stepped by the
 * hold's own update before any view program runs), `seconds`, the body's `x`, `y` and `z`, and `count` (holds started on
 * this page). Client presentation only: the server's drops and their checks are the ordinary harvest's.
 */
import type { Animal } from '@wildshard/engine/entities/AnimalView';
import type { StepSurface } from '@wildshard/engine/audio/surface';
import type { ShardContext } from '../shard/context';
import { installEnteredRuntimeService, retainsRuntimeServices } from '../shard/retainedHooks';
import { HeldEquipment } from '../weapons/heldEquipment';
import { restoreCoat } from './speciesViewSlots';
import { harvestTimeOf, holdReading, TIMED_HARVEST_SYSTEM, type HarvestReading, type HarvestTime } from './timedHarvestBook';

/** What a hold reads of a body: its species' time, its place and its fade. */
export type HoldBody = Pick<Animal, 'harvestTime' | 'position' | 'fadeOut'>;
/** The hold's player services: the weapon it stows, the step it sounds, the swim that keeps the weapon stowed, the tool. */
export interface TimedHoldPorts<B extends HoldBody> {
  readonly weapons: { enabled: boolean; visible: boolean; setEnabled: (on: boolean) => void };
  readonly step: (surface?: StepSurface) => void;
  readonly swimming: () => boolean;
  readonly tool: { update: (t: number, length?: number) => void } | null;
  /** the harvest the page had before (absent: drops at once and the body fades) */
  readonly previous?: (body: B, give: () => void, cancel?: () => void) => void;
  /** whether the weapon's state is kept for a retained home's next entry */
  readonly retained: boolean;
}
/** One page's hold: `harvest` starts it (or harvests at once), `update` steps it, `interrupt` ends it unrewarded. */
export class TimedHold<B extends HoldBody> {
  private give: (() => void) | null = null;
  private cancel: (() => void) | undefined;
  private time: HarvestTime | null = null;
  private interrupted: { enabled: boolean; visible: boolean } | undefined;
  private previousWeapons: { enabled: boolean; visible: boolean } | undefined;
  readonly reading: HarvestReading;
  private readonly ports: TimedHoldPorts<B>;
  constructor(reading: HarvestReading, ports: TimedHoldPorts<B>) { this.reading = reading; this.ports = ports; }

  get busy(): boolean { return this.reading.active; }

  harvest(body: B, give: () => void, cancel?: () => void): void {
    const own = harvestTimeOf(body.harvestTime), { weapons, previous } = this.ports, reading = this.reading;
    if (own === null) {
      if (previous !== undefined) previous(body, give, cancel);
      else { give(); body.fadeOut(); }
      return;
    }
    // a second harvest mid-hold (the prompt is held while busy): the first one's drops land now
    if (reading.active) { const first = this.give; this.give = null; first?.(); if (this.time?.keep === false) reading.body?.fadeOut(); }
    if (this.ports.retained && !reading.active) this.previousWeapons = { enabled: weapons.enabled, visible: weapons.visible };
    reading.active = true; reading.elapsed = 0; reading.seconds = own.seconds; reading.body = body; reading.count++;
    this.give = give; this.cancel = cancel; this.time = own;
    weapons.setEnabled(false); weapons.visible = false;
    this.ports.step(own.step);
  }

  /** Step the hold. The tool shows its last pose on the frame the hold ends and hides on the next, as a timed beat's did. */
  update(dt: number): void {
    const reading = this.reading, time = this.time, { tool, weapons } = this.ports;
    if (!reading.active || time === null) { tool?.update(-1); return; }
    reading.elapsed += dt;
    if (time.tool) tool?.update(reading.elapsed, time.seconds); else tool?.update(-1);
    if (reading.elapsed < time.seconds) return;
    const body = reading.body, give = this.give;
    this.reset();
    give?.();
    if (!time.keep) body?.fadeOut();
    if (!this.ports.swimming()) { weapons.setEnabled(true); weapons.visible = true; }
  }

  /** A retained home left mid-hold: no drops, the reservation released, the body's coat its own again (a view program's
   *  dim for the harvest undone), the weapon's state kept for the next entry. */
  interrupt(): void {
    if (this.reading.active) {
      this.interrupted = this.previousWeapons; const cancel = this.cancel, body = this.reading.body;
      this.reset(); if (body !== null) restoreCoat(body); cancel?.();
    }
    this.ports.tool?.update(-1);
  }
  /** A retained home entered: an interrupted hold's weapon state comes back (never on the road). */
  enter(): void {
    const was = this.interrupted; if (was === undefined) return;
    this.ports.weapons.setEnabled(was.enabled); this.ports.weapons.visible = was.visible; this.interrupted = undefined;
  }

  private reset(): void {
    const reading = this.reading;
    reading.active = false; reading.elapsed = 0; reading.body = null; this.give = null; this.cancel = undefined; this.time = null;
  }
}

/** Install the page's timed harvest over its harvest hook. `tool` builds the held tool (any species shows it). */
export function installTimedHarvest(ctx: ShardContext, options: { readonly tool: boolean }): void {
  const runtime = ctx.game.runtime, world = runtime?.world, play = runtime?.play;
  if (runtime === undefined || world === undefined || world === null || play === undefined || play === null) throw new Error('Timed harvest needs its player services');
  const hooks = runtime.hooks, weapons = play.weapons, audio = play.audio, player = world.player;
  const previous = hooks.harvest, previousBusy = hooks.harvestBusy, retained = retainsRuntimeServices(ctx);
  const hold = new TimedHold<Animal>(holdReading(hooks, ctx.scope), {
    weapons, retained, swimming: () => player.swimming,
    tool: options.tool ? HeldEquipment.find(ctx.manifest.slug)?.tool(ctx, { len: 1 }) ?? null : null,
    // the kneel's one step, on the species' own surface, else the ground the player stands on
    step: own => { const surface: StepSurface | undefined = own ?? hooks.stepSurface?.(player.position); audio.footstep(false, surface); },
    ...(previous === undefined ? {} : { previous }),
  });
  ctx.system({ id: TIMED_HARVEST_SYSTEM, phase: 'update', before: ['main.frame'], run: dt => { hold.update(dt); } });
  if (retained) installEnteredRuntimeService(ctx, scope => { hold.enter(); scope.onDispose(() => { hold.interrupt(); }); });
  const harvest = (body: Animal, give: () => void, cancel?: () => void): void => { hold.harvest(body, give, cancel); };
  const busy = (): boolean => hold.busy || previousBusy?.() === true;
  hooks.harvest = harvest; hooks.harvestBusy = busy;
  ctx.scope.onDispose(() => {
    if (hooks.harvest === harvest) { if (previous === undefined) delete hooks.harvest; else hooks.harvest = previous; }
    if (hooks.harvestBusy === busy) { if (previousBusy === undefined) delete hooks.harvestBusy; else hooks.harvestBusy = previousBusy; }
  });
}
