/** HOST-AUDIT HA16: the timed harvest's row reading and the page's `harvest` view value (game/population/timedHarvest),
 *  kept apart from the hold so a view program's page values load without the held tool. */
import type { Scope } from '@wildshard/engine/app/scope';
import type { Animal } from '@wildshard/engine/entities/AnimalView';
import { GROUND_SURFACES, type StepSurface } from '@wildshard/engine/audio/surface';

/** The hold's own system: view programs sample the page's `harvest` value after it steps. */
export const TIMED_HARVEST_SYSTEM = 'game.harvest.timed';
const MOST_SECONDS = 60;

/** A species' timed harvest: how long the hold lasts, whether the held tool shows, whether the body stays after it, and
 *  the surface its kneeling step sounds (format 0.108 `step`; absent: the ground the player stands on). */
export interface HarvestTime { readonly seconds: number; readonly tool: boolean; readonly keep: boolean; readonly step?: StepSurface }
const STEP_SURFACES: ReadonlySet<string> = new Set<StepSurface>([...GROUND_SURFACES, 'litter', 'gravel', 'mud', 'wet', 'metal']);
const isStep = (value: unknown): value is StepSurface => typeof value === 'string' && STEP_SURFACES.has(value);

/** A species row's `harvestTime` as declared (read off the row so it reads on either format pin), admitted; null when
 *  it has none. */
export function harvestTimeOf(time: unknown): HarvestTime | null {
  if (time === undefined) return null;
  if (typeof time !== 'object' || time === null) throw new Error('Invalid harvest time');
  const seconds: unknown = Reflect.get(time, 'seconds'), tool: unknown = Reflect.get(time, 'tool'), keep: unknown = Reflect.get(time, 'keep');
  const step: unknown = Reflect.get(time, 'step');
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > MOST_SECONDS
    || (tool !== undefined && typeof tool !== 'boolean') || (keep !== undefined && typeof keep !== 'boolean')
    || (step !== undefined && !isStep(step))) throw new Error('Invalid harvest time');
  return { seconds, tool: tool === true, keep: keep === true, ...(step === undefined ? {} : { step }) };
}

/** What the page's `harvest` value reads (one hold a scope). */
export interface HarvestReading { active: boolean; elapsed: number; seconds: number; body: Pick<Animal, 'position' | 'fadeOut'> | null; count: number }
/** Keyed by the runtime's hooks (the harvest hook's own owner), so an entered view program finds its page's hold. */
const readings = new WeakMap<object, HarvestReading>();
/** A runtime's one hold reading, made for its timed harvest (refused twice) and dropped with the installing scope. */
export function holdReading(hooks: object, scope: Scope): HarvestReading {
  if (readings.has(hooks) || scope.disposed || scope.disposing) throw new Error('Duplicate timed harvest');
  const reading: HarvestReading = { active: false, elapsed: 0, seconds: 0, body: null, count: 0 };
  readings.set(hooks, reading); scope.onDispose(() => { if (readings.get(hooks) === reading) readings.delete(hooks); });
  return reading;
}
/** The `harvest` value source of a runtime's timed harvest (by its hooks), or null when its page installed none. */
export function harvestViewValues(hooks: object | undefined): ((field: string) => number) | null {
  const reading = hooks === undefined ? undefined : readings.get(hooks);
  if (reading === undefined) return null;
  return field => {
    switch (field) {
      case 'active': return reading.active ? 1 : 0;
      case 'elapsed': return reading.active ? reading.elapsed : 0;
      case 'seconds': return reading.seconds;
      case 'x': return reading.body?.position.x ?? 0;
      case 'y': return reading.body?.position.y ?? 0;
      case 'z': return reading.body?.position.z ?? 0;
      case 'count': return reading.count;
      default: return Number.NaN;
    }
  };
}
