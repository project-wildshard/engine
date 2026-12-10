import type { FindsCatalogueRows } from '../bag/findsCatalogue';
import { parseLootEconomy, parseBarterEconomy, type BarterEconomy, type LootEconomy } from '@wildshard/format/lootEconomy';
import { keptItems, type KeptItems } from '../loot/Owned';
import { Weather, type WeatherProfile } from '@wildshard/engine/world/weather';
import { climateOdds } from '../weather/climate';
import { climateProgramOf, weatherFirstOf } from '../weather/climateProgramRows';
import { DayCycle } from '@wildshard/engine/world/dayCycle';
import { worldDaySpec } from '../looks/worldDay';
import type { DayCurves } from '../looks/dayClock';
import type { Rng } from '@wildshard/format/seededRng';
import type { ShardCompendium, EntryDef, EntryStats } from '../compendium/types';
import type { JournalRow } from '@wildshard/format/compendiumRows';
import type { ShardFolder } from '../shardfile/shardFolder';
import { outputDescriptor } from '../shardfile/outputDescriptor';
import type { LootPresentation } from '../../../client/game/loot/runtime';
import type { ShardRows } from '@wildshard/format/rows';
import { sketchReference, type CompendiumSketch } from '@wildshard/format/sketch';

/** A plain chain row (OF23e3: a row that names its program is not one; its native assembly runs it). */
export type PlainWeatherRow = Exclude<ShardRows['weather'][number], { readonly program: string }>;
/** Expand a table of authored outputs into the existing seeded weather mechanism. */
export function declaredWeather(row: PlainWeatherRow, rng: Rng): Weather { return new Weather(declaredWeatherProfile(row), rng); }
/** A plain row's chain: its states, their lengths (HOST-AUDIT HA9: a state's `first` length when the chain starts in it),
 *  each state's numbers, its modes, and a climate's odds. A climate with a `program` keeps its numbers where the program
 *  last wrote them: no state's constants overwrite them. */
export function declaredWeatherProfile(row: PlainWeatherRow): WeatherProfile {
  const states = new Map(row.states.map((state) => [state.id, state])), programmed = climateProgramOf(row) !== undefined;
  const firsts = row.states.flatMap((state) => { const first = weatherFirstOf(state); return first === undefined ? [] : [[state.id, first] as const]; });
  const profile: WeatherProfile = { states: row.states.map((state) => state.id), next: Object.fromEntries(row.states.map((state) => [state.id, state.next])),
    length: Object.fromEntries(row.states.map((state) => [state.id, state.length])), soak: row.soak, dry: row.dry,
    ...(firsts.length === 0 ? {} : { firstLength: Object.fromEntries(firsts) }),
    initial: () => ({ ...row.initial }), numbers: ({ state, prev }) => {
      if (programmed) return { ...prev };
      const selected = states.get(state); if (selected === undefined) throw new Error('Unknown declared weather state'); return { ...selected.numbers };
    }, modes: Object.fromEntries(row.modes.map((mode) => [mode.id, mode.hold === null ? 'none' : { hold: mode.hold, at: mode.at, dry: mode.dry }])) };
  // HOST-AUDIT HA9: a climate's odds pick the next state; a row without odds draws nothing new
  const nextOf = row.climate === undefined ? undefined : climateOdds(row.climate);
  return nextOf === undefined ? profile : { ...profile, nextOf };
}
/** HOST-AUDIT HA6 (G2): the shard's one `world/days` row runs the engine's day clock (`worldDaySpec`); `curves` are a
 *  not-yet-rebuilt look's light curves. */
export function declaredDay(row: ShardRows['days'][number], curves?: DayCurves): DayCycle { return new DayCycle(worldDaySpec(row, curves)); }
/** Constant stamp/stat data supplies the existing compendium without authored closures. */
export function declaredCompendium(row: ShardRows['compendiums'][number], rows: ShardRows, chunkId: string, sketchData?: (ref: string) => string): ShardCompendium {
  if ('kind' in row) return declaredJournal(row, sketchData);
  const kinds = new Map(rows.species.map((species) => [species.id, species.kind]));
  return { chunkId, skin: { className: row.className, title: row.title, tabs: row.tabs, stamp: () => row.stamp, stats: () => row.stats.map((stat) => ({ ...stat })) },
    entries: row.entries.map(({ sketch, species, ...entry }) => {
      const kind = kinds.get(species); if (kind === undefined) throw new Error('Unknown compendium species');
      if (sketchData === undefined && (!sketch.startsWith('data:image/svg+xml,') || !sketchReference(sketch))) throw new Error('Compendium hash or unsafe SVG requires admitted sketch data');
      return { ...entry, plate: { sketch: sketchData?.(sketch) ?? sketch }, match: { kind } };
    }) };
}
/** Evaluate bounded display selectors against existing journal state, without authored functions. */
function journalStats(rules: JournalRow['stats']['default'], entry: EntryDef, state: EntryStats): { label: string; value: string }[] {
  return rules.map(rule => {
    let value: string;
    switch (rule.value) {
      case 'seen': value = String(state.seen); break;
      case 'taken': value = String(state.taken); break;
      case 'best': value = state.best > 0 ? `${state.best}${rule.suffix ?? ''}` : rule.fallback ?? ''; break;
      case 'rarity': value = state.state !== 'unknown' && entry.rarity !== undefined ? rule.words?.[entry.rarity] ?? entry.rarity : rule.fallback ?? ''; break;
      case 'status': value = rule.words?.[state.state] ?? rule.fallback ?? ''; break;
      default: throw new Error('Unknown journal stat selector');
    }
    return { label: rule.label, value };
  });
}
function declaredJournal(row: JournalRow, image?: (ref: string) => string): ShardCompendium {
  if (image === undefined) throw new Error('Rich journal requires admitted image URLs');
  // format 0.56 (shard-format 036b383, codex-ci21): every selector names an image, never a glyph
  const icons = row.icons.map(rule => ({ ...rule, resolved: { image: image(rule.image), ...(rule.tint === undefined ? {} : { tint: rule.tint }) } }));
  const entries = row.entries.map(entry => ({ ...entry, plate: { ...entry.plate, sketch: image(entry.plate.sketch),
    ...(entry.plate.silhouette === undefined ? {} : { silhouette: image(entry.plate.silhouette) }) } }));
  return { chunkId: row.chunkId, skin: { className: row.className, title: row.title, tabs: row.tabs,
    ...(row.trophyTab === undefined ? {} : { trophyTab: row.trophyTab }),
    stamp: entry => entry.kind === 'place' ? row.stamp.place : row.stamp.default,
    icon: entry => icons.find(rule => (rule.entryKind === undefined || rule.entryKind === entry.kind)
      && (rule.matchKind === undefined || rule.matchKind === entry.match?.kind))?.resolved,
    stats: (entry, state) => journalStats(entry.kind === 'place' ? row.stats.place : row.stats.default, entry, state),
    ...(row.chalk === undefined ? {} : { chalk: { ...row.chalk, atlas: image(row.chalk.atlas) } }) }, entries,
    ...(row.trophies === undefined ? {} : { trophies: row.trophies }), ...(row.wall === undefined ? {} : { wall: row.wall }) };
}
/** Resolve images through the product's logical blob inventory, never adjacent URL guesses.
 * Vector rows use an already-admitted sketch map or their bounded inline data. */
export function declaredFolderCompendium(product: ShardFolder, id: string, sketches: ReadonlyMap<string, CompendiumSketch> = new Map()): ShardCompendium {
  const rows = product.shardfile.rows, row = product.section('ui/compendium').rows.compendiums.find(value => value.id === id);
  if (row === undefined) throw new Error('Missing admitted compendium row');
  return declaredCompendium(row, rows, product.slug, ref => {
    if (ref.startsWith('data:image/svg+xml,') && sketchReference(ref)) return sketches.get(ref)?.data ?? ref;
    if (!('kind' in row)) {
      const sketch = sketches.get(ref); if (sketch !== undefined) return sketch.data;
      if (ref.startsWith('data:image/svg+xml,') && sketchReference(ref)) return ref;
      throw new Error('Missing admitted compendium sketch');
    }
    const file = outputDescriptor(product.shardfile)?.index.files.find(value => value.hash === ref);
    if (file?.kind !== 'image' || file.name === undefined) throw new Error('Journal image has no admitted logical name');
    return product.url(file.name);
  });
}
/** Presentation uses the existing purse and a registered cue; data cannot install callbacks. */
export function declaredLootPresentation(row: Extract<ShardRows['loot'][number], { gear: string }>, cue: (id: string) => void): LootPresentation {
  return { gear: (purse) => ({ coins: purse.coins }), finds: null, marks: null, charted: () => row.charted, chime: () => { cue(row.chime); } };
}

type EconomyGrant<K extends string> = Omit<LootEconomy['grants']['player'][number], 'key' | 'unless'> & { key: K; unless?: K[] };
/** Economy metadata with identifiers admitted by the existing ownership service. */
export interface DeclaredLootEconomy extends Omit<LootEconomy, 'goods' | 'grants' | 'finds'> {
  progression: { flags: string[]; states: { earned: { id: string; text: string }[]; displayCount: number; next: number | null }[]; glow: { owned: string; curve: NonNullable<LootEconomy['progression']>['glow']['curve'] } };
  goods: (Omit<LootEconomy['goods'][number], 'id' | 'needs'> & { id: string; needs?: string })[];
  grants: { player: EconomyGrant<string>[]; worn: EconomyGrant<string>[]; weapons: EconomyGrant<string>[] };
  finds: FindsCatalogueRows<string>;
}
/** Resolve portable economy rows before any live state is touched. The current Owned service remains authoritative. */
export function declaredLootEconomy(rows: ShardRows['loot'], kind: 'barter'): BarterEconomy;
export function declaredLootEconomy(rows: ShardRows['loot'], kind: undefined, kept: KeptItems): DeclaredLootEconomy;
export function declaredLootEconomy(rows: ShardRows['loot'], kind?: 'barter', kept: KeptItems = keptItems()): DeclaredLootEconomy | BarterEconomy {
  const sources = rows.filter(row => row.economy !== undefined);
  if (sources.length !== 1) throw new Error('Exactly one admitted economy payload is required');
  if (kind === 'barter') return parseBarterEconomy(sources[0]?.economy);
  const economy = parseLootEconomy(sources[0]?.economy);
  const owned = (id: string): string => { if (!kept.has(id)) throw new Error('Unknown economy ownership'); return id; };
  const worn = (id: string): string => { const key = owned(id); if (!kept.cosmetic(key)) throw new Error('Economy worn grant requires a cosmetic'); return key; };
  const grants = <K extends string>(entries: LootEconomy['grants']['player'], key: (id: string) => K) => entries.map(({ key: id, unless, ...row }) => ({ ...row, key: key(id), ...(unless === undefined ? {} : { unless: unless.map(key) }) }));
  const progression = economy.progression;
  if (progression === undefined) throw new Error('Missing economy progression');
  return { ...economy, goods: economy.goods.map(({ id, needs, ...good }) => ({ ...good, id: owned(id), ...(needs === undefined ? {} : { needs: owned(needs) }) })),
    progression: { ...progression, states: progression.states.map(state => ({ ...state, earned: state.earned.map(reward => ({ ...reward, id: owned(reward.id) })) })), glow: { ...progression.glow, owned: owned(progression.glow.owned) } },
    grants: { player: grants(economy.grants.player, owned), worn: grants(economy.grants.worn, worn), weapons: grants(economy.grants.weapons, owned) },
    finds: { ...economy.finds, sections: economy.finds.sections.map(section => {
      const items = section.items.map(item => {
        const sticker: FindsCatalogueRows<string>['sections'][number]['items'][number] = 'owned' in item
          ? { label: item.label, icon: item.icon, owned: owned(item.owned) } : { label: item.label, icon: item.icon, flag: item.flag };
        if (item.prize !== undefined) return Object.assign(sticker, { prize: item.prize });
        return sticker;
      });
      const result: FindsCatalogueRows<string>['sections'][number] = { title: section.title, items };
      return Object.assign(result, section.dense === undefined ? {} : { dense: section.dense }, section.wide === undefined ? {} : { wide: section.wide });
    }) } };
}
