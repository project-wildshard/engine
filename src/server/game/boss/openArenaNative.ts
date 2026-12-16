/** An open arena on a host (P1-E3.4): its brain encounter (HA18) over native weather, mounted inputs, patrol actors, heart
 *  contacts and declared saves. No command arms or damages it. A tape installs it through its own wrappers; only a net
 *  room installs it from the assembly, so a one-player save keeps its adapters. */
import type { SimHost } from '@wildshard/engine/sim';
import type { HuntBody } from '@wildshard/engine/ai/hunt';
import type { Wind } from '@wildshard/engine/world/worldWind';
import { readArenaScriptData, type ArenaDraw, type OpenArenaViews } from '../../../shared/game/boss/openArenaFight';
import type { ViewCamera } from '@wildshard/engine/script/viewProgram';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { OpenArenaRoom } from './openArenaRoom';
import { patrolOf } from './patrolNative';
import { mountSeatOf } from '../riding/mountSeat';
import { respawnNativeMounted } from '../riding/nativeTaming';
import { nativeGroupCollection } from '../shardfile/groupRuntime';
import { applyWeatherCover, type WeatherReactions } from '../weather/reactions';
import { prepareChapterRecords } from '../quest/chapterRecords';
import { heldArmsOf, type HeldArrowTargets, type HeldCommand } from '../weapons/nativeHeld';
import { heldArrowTargets } from '../weapons/nativeHeldTargets';
import { installOpenArenaBrain, openArenaBrainOf, openArenaProductBrain } from './openArenaBrain';

/** The original tape adapter uses the same registered encounter target. */
export const openArenaArrows: HeldArrowTargets = heldArrowTargets;

/** The assembly row. */
export interface OpenArenaRow { readonly id: string; readonly fight: string; readonly geometry: string; readonly view: string; readonly groups: string;
  readonly input: { readonly use: string; readonly skip: string }; readonly target: string; readonly grants: readonly { readonly item: string; readonly count: number }[] }
/** The drawing side's stand-ins, which a headless host lends: a server draws nothing, but the fight reads its body and its eased pose. */
export interface OpenArenaPresentation {
  readonly views: (host: SimHost, data: ArenaScriptData) => OpenArenaViews<ArenaDraw>;
  readonly camera: () => ViewCamera;
}
/** What one install borrows. `grantItem` files a taken reward; a tape's wrapper leaves it out. */
export interface OpenArenaPorts { readonly presentation: OpenArenaPresentation; readonly commands: () => readonly HeldCommand[]; readonly ledger: { readonly fact: (name: string, actorId: string) => void }; readonly restoring: boolean;
  readonly closedInputOwner?: ((host: SimHost) => void) | undefined; readonly grantItem?: ((player: string, item: string, count: number) => void) | undefined }
/** One arena's lifecycle and the loans it gives its host. */
export interface OpenArenaRuntime {
  readonly eliteDamage: (actor: HuntBody, request: { readonly point: { readonly x: number; readonly z: number } }) => number;
  readonly advance: (dt: number) => void;
  readonly observeWeather: (actual: { readonly wind: Wind; readonly storm: WeatherReactions }) => void;
  /** Reserve the cover phase before the weather and body owners start ticking. */
  readonly cover: () => void;
  readonly install: (ports: OpenArenaPorts) => void;
}

/** Read the arena's rows now, then bind each install to its own host. */
export async function prepareOpenArenaHost(product: Pick<ShardFolder, 'json' | 'section' | 'file' | 'shardfile' | 'has'>, row: OpenArenaRow): Promise<(host: SimHost) => OpenArenaRuntime> {
  const data = await readArenaScriptData(product, { fight: row.fight, geometry: row.geometry });
  // HA18 step 4 (titan-11): the arena's brain is the product's own encounter row's; a product with none is refused
  const brain = openArenaProductBrain(product, data);
  if (brain === undefined) throw new Error(`Open arena ${row.id} names no brain encounter ${data.definition.id}: the arena's own fight is gone (HA18)`);
  const [prefix] = row.id.split('.');
  const installRecords = await prepareChapterRecords(product, { step: `${prefix ?? row.id}.chapter-records`, elites: `${prefix ?? row.id}.elites` });
  return host => {
    let weather: Parameters<OpenArenaRuntime['observeWeather']>[0] | undefined;
    let advance: ((dt: number) => void) | undefined;
    // the weather cover's read of the brain encounter
    let engagedNow: (() => boolean) | undefined;
    let brainShare: ((actor: HuntBody, at: { readonly x: number; readonly z: number }) => number | undefined) | undefined;
    const install = (ports: OpenArenaPorts): void => {
      const actual=weather,mount=mountSeatOf(host),patrolOwner=patrolOf(host),[first]=host.players.values();
      const env=nativeGroupCollection(host,row.groups).environment;
      if(actual===undefined||mount===undefined||patrolOwner===undefined||env===undefined||first===undefined||openArenaBrainOf(host)!==undefined)throw new Error('Open arena requires its actual world owners');
      const records=installRecords(host,ports.ledger);
      const weapons=():NonNullable<ReturnType<typeof heldArmsOf>>=>{const owner=heldArmsOf(host);
        if(owner===undefined)throw new Error('Open arena requires its actual held equipment owner');return owner;};
      // HA18 step 4: the arena is its brain encounter's, over the same world owners
      const room=new OpenArenaRoom(host,data,(player,position,yaw)=>{respawnNativeMounted(host,position,yaw,data.view.respawn,player.id);weapons().of(player).refill();});
      const branch=installOpenArenaBrain(host,data,row,ports,{actual,patrol:patrolOwner,env,records,room,grants:row.grants},brain);
      advance=branch.advance;engagedNow=branch.engaged;brainShare=branch.eliteDamage;
      host.scope.onDispose(()=>{advance=undefined;weather=undefined;engagedNow=undefined;brainShare=undefined;});
    };
    return {
      eliteDamage: (actor, request) => brainShare?.(actor, request.point) ?? 1,
      advance: dt => {
        if (advance === undefined) throw new Error('Arena owner was not installed before patrol advance');
        advance(dt);
      },
      observeWeather: actual => { weather = actual; },
      cover: () => {
        host.onStep(`${row.id}.weather-cover`, () => {
          if (engagedNow === undefined || weather === undefined) throw new Error('Arena weather cover lost its entered owners');
          applyWeatherCover(weather.storm.weather, weather.storm.inputs, host.events.ask('weather.indoors', 0) > 0, engagedNow());
        });
      },
      install,
    };
  };
}

/** The tape API used by previously packed shard fixtures. Each tape still
 * binds the same host-owned lifecycle before its first registration. */
export interface OpenArenaPlan {
  readonly eliteDamage: (host: SimHost, ...args: Parameters<OpenArenaRuntime['eliteDamage']>) => number;
  readonly advance: (host: SimHost, dt: number) => void;
  readonly observeWeather: (host: SimHost, actual: Parameters<OpenArenaRuntime['observeWeather']>[0]) => void;
  readonly cover: (host: SimHost) => void;
  readonly install: (host: SimHost, ports: OpenArenaPorts) => void;
}

export async function prepareOpenArena(product: Parameters<typeof prepareOpenArenaHost>[0], row: OpenArenaRow): Promise<OpenArenaPlan> {
  const bind = await prepareOpenArenaHost(product, row);
  const tapes = new WeakMap<SimHost, OpenArenaRuntime>();
  const tape = (host: SimHost): OpenArenaRuntime => {
    const current = tapes.get(host);
    if (current !== undefined) return current;
    const arena = bind(host);
    tapes.set(host, arena);
    host.scope.onDispose(() => { tapes.delete(host); });
    return arena;
  };
  return {
    eliteDamage: (host, actor, request) => tape(host).eliteDamage(actor, request),
    advance: (host, dt) => { tape(host).advance(dt); },
    observeWeather: (host, actual) => { tape(host).observeWeather(actual); },
    cover: host => { tape(host).cover(); },
    install: (host, ports) => { tape(host).install(ports); },
  };
}
