// HOST-AUDIT HA19 (format 0.116): a quest composition's spots as quest table rows (`quests/quests` `spots`), each in a
// role at a `world/tags` point by id. Read with the composition's `placed`, they are the places a zone's spots file
// held (a `quests/native-spots.json`), key for key in its canonical order, with the points' own numbers.
import { PlaceTagIndex, type ResolvedPlacePoint } from '../../../shared/game/shardfile/placeTags';

/** One `quests/quests` spot, as the format admits it (`quest-table.ts` `QuestSpot`). */
type Spot = Readonly<{ id: string; role: string; place: string; kind?: string; prompt?: string; label?: string }>;
interface Point { readonly x: number; readonly y: number; readonly z: number }
interface Prompt extends Point { readonly radius: number }
/** The composition's places, as its spots file spelled them. */
export interface PlacedQuestSpots {
  readonly board?: Prompt;
  readonly cable: { readonly bottom: Point; readonly landing?: Point; readonly prompt: Prompt; readonly top: Point };
  readonly people: readonly { readonly at: Point; readonly kind: string; readonly prompt: Prompt }[];
  readonly pickup?: Prompt;
  readonly rows: readonly { readonly id: string; readonly kind: string; readonly prompt: Point | null; readonly x: number; readonly y: number; readonly yaw: number; readonly z: number }[];
  readonly signals: Readonly<Record<string, Prompt>>;
  readonly sword?: Prompt & { readonly label?: string };
  readonly talk?: Prompt & { readonly label?: string };
}

/** The spots at their points; a point the section lacks, one riding what is not there, or a prompt with no radius
 *  refuses by name. */
export function questSpotPlaces(spots: readonly Spot[], tags: unknown): PlacedQuestSpots {
  const index = new PlaceTagIndex(tags);
  const pointOf = (spot: Spot, id: string): ResolvedPlacePoint => {
    const point = index.point(id);
    if (point === undefined || point === null) throw new Error(`Quest spot ${spot.id} stands at ${id}, which world/tags does not place`);
    return point;
  };
  const at = (spot: Spot, id: string): Point => { const { pose } = pointOf(spot, id); return { x: pose.x, y: pose.y, z: pose.z }; };
  const prompt = (spot: Spot, id: string): Prompt => {
    const point = pointOf(spot, id);
    if (point.radius === undefined) throw new Error(`Quest spot ${spot.id}'s prompt point ${id} has no radius`);
    return { radius: point.radius, x: point.pose.x, y: point.pose.y, z: point.pose.z };
  };
  const labelled = (spot: Spot): Prompt & { readonly label?: string } => spot.label === undefined ? prompt(spot, spot.place) : { label: spot.label, ...prompt(spot, spot.place) };
  const one = (role: Spot['role']): Spot | undefined => spots.find(spot => spot.role === role);
  const need = (role: Spot['role']): Spot => { const spot = one(role); if (spot === undefined) throw new Error(`Quest spots name no ${role}`); return spot; };
  const kind = (spot: Spot): string => { if (spot.kind === undefined) throw new Error(`Quest spot ${spot.id} names no kind`); return spot.kind; };
  const rows = spots.filter(spot => spot.role === 'row').map(spot => {
    const { pose } = pointOf(spot, spot.place);
    return { id: spot.id, kind: kind(spot), prompt: spot.prompt === undefined ? null : at(spot, spot.prompt), x: pose.x, y: pose.y, yaw: pose.yaw, z: pose.z };
  });
  const people = spots.filter(spot => spot.role === 'person').map(spot => {
    if (spot.prompt === undefined) throw new Error(`Quest spot ${spot.id} names no prompt`);
    return { at: at(spot, spot.place), kind: kind(spot), prompt: prompt(spot, spot.prompt) };
  });
  const signals = Object.fromEntries(spots.filter(spot => spot.role === 'signal').map(spot => [spot.id, prompt(spot, spot.place)] as const));
  const [board, pickup, talk, sword, landing] = [one('board'), one('pickup'), one('talk'), one('sword'), one('cable.landing')];
  const [top, bottom, cable] = [need('cable.top'), need('cable.bottom'), need('cable.prompt')];
  return {
    ...(board === undefined ? {} : { board: prompt(board, board.place) }),
    cable: { bottom: at(bottom, bottom.place), ...(landing === undefined ? {} : { landing: at(landing, landing.place) }), prompt: prompt(cable, cable.place), top: at(top, top.place) },
    people,
    ...(pickup === undefined ? {} : { pickup: prompt(pickup, pickup.place) }),
    rows, signals,
    ...(sword === undefined ? {} : { sword: labelled(sword) }),
    ...(talk === undefined ? {} : { talk: labelled(talk) }),
  };
}
