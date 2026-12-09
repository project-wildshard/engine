// oxlint-disable-next-line import/no-unassigned-import -- The sim's Math goes in before any module body runs.
import '../../shared/engine/core/portableMathFirst';
import {createNativeHeadlessTape} from '../../shared/host/headlessTape';
import { installNativeWalkBounds } from './headless/nativeBounds';
import { installWalkRopeBodies } from './headless/ropeBodies';
import { runHeadlessJourney } from '../../shared/host/headlessJourney';
import { fillNativeCombatFrame, headlessAssemblyPorts, validateHeadlessCommandOwners, type HeadlessRuntimeInput, type HeadlessRuntimeInstallation, type HeadlessRuntimePreparation, type HeadlessRuntimePlan, type PrepareHeadlessRuntime, type NativeHeadlessResident } from '../../server/host/headlessRuntime';
import { prepareAssetDecoders } from '@wildshard/format/shardfileAssets';
import { loadHeadlessFolder } from '../../server/host/headlessFolder';
import { hasDeclaredClientPage } from '@wildshard/format/runtimeBinds';
import { prepareFolderRuntimePlan } from '../../server/game/shardfile/nativePlan';
import { MoverScriptDriver, type MoverRuntime } from '../../server/game/movers/mover';
import { installCableModes } from '../../shared/engine/player/modes';
import { createNativeCombatFrame } from '../../server/game/weapons/nativeItems';
import { createSimHost, type SimHost , type SimCommand } from '../../server/engine/sim';
import { createSimSnapshotSerializer, admitSimSnapshotBytes, decodeSimSnapshotBytes, snapshotSimHostBytes, type SimSnapshot, type SimSnapshotBytes } from '../../shared/engine/sim/snapshot';
import { restoreSimHost } from '../../server/engine/sim/restore';
import { simPlayerCommand, type HeadlessCommand, type HeadlessEffect } from '../../shared/host/tickProtocol';
import type { TickWorkerAdapter } from '../../server/host/tickWorkerLoop';
import { leadCommands, leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { saveRevision } from '../../shared/game/shardfile/saveRevision';
import { HOVERBOARD } from '../../shared/game/hoverboard/board';
import { installSimReads, simReadsSection } from '../../server/game/shardfile/simReads';

/** The world a product's own native plan builds: what the tick worker runs, for proofs that wrap or drive it. */
export const prepareFolderPlan: PrepareHeadlessRuntime = ({ product, assets, rapier }) => prepareFolderRuntimePlan(product, assets, headlessAssemblyPorts(rapier));

/** Direct typed proof composition; no module URL, dynamic code lookup or authored factory selection. */
export async function prepareNativeProof(provided: HeadlessRuntimeInput, prepare: PrepareHeadlessRuntime): Promise<HeadlessRuntimePlan> {
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(provided.shard.identity.slug)) throw new Error('Invalid native product identity');
  await prepareAssetDecoders();
  const product=provided.product ?? await loadHeadlessFolder(`out/${provided.shard.identity.slug}`);
  if(product.slug!==provided.shard.identity.slug || product.revision!==saveRevision(provided.shard.identity)) throw new Error('Native product and admitted identity differ');
  const preparation: HeadlessRuntimePreparation={...provided,product};
  const source=product.shardfile,plan=await prepare(preparation);
  const identity = { id: source.identity.slug, seed: source.identity.seed };
  if (plan.level.id !== identity.id || plan.level.seed !== identity.seed) throw new Error('Native runtime simulation identity mismatch');
  const reads = simReadsSection(provided.sections, product);
  return { ...plan, install: (host, context) => {
    // H18, as the tick worker's resident does first: the server runs no view module, so a product's sim reads go in before
    // its plan, or an open arena or slots owner refuses a world whose reads it can't find
    installSimReads(host, reads);
    installCableModes(host.scope, source.modes?.traverse ?? [], host.flags).bindNative(host);
    const carried = source.runtime?.binds?.includes('movers') === true || hasDeclaredClientPage(source)
      ? source.movers.filter(row => row.carry !== undefined) : [];
    if (carried.length > 0) {
      let motion: MoverRuntime | null = null;
      host.onStep('movers.commands', () => {
        if (motion === null) throw new Error('Missing installed mover owner');
        for (const command of context.commands()) if (command.kind === 'script' && carried.some(row => row.id === command.actorId)) {
          if (command.value !== 1 && command.value !== 2) throw new Error('Invalid mover ride command');
          motion.command(command.actorId, command.value);
        }
      });
      motion = new MoverScriptDriver(carried, host).install(host, { content: { identity: source.identity,
        sim: { ...source.sim, bindings: [] }, state: source.state }, assets: new Map(),
        rules: { fields: {}, archetypes: [], events: [], maxEntities: 32 } },
      { id: 'movers.carried', restoring: context.restoring, restoreFlags: new Set(host.flags.all), drive: true });
    }
    plan.install(host, context);
  } };
}

/** Keep the native transaction, restore and tick fences in the direct gameplay proof. */
export async function createNativeProofResident(preparation: HeadlessRuntimeInput, prepare: PrepareHeadlessRuntime, snapshot?: string | Readonly<SimSnapshot | SimSnapshotBytes>): Promise<NativeHeadlessResident> {
  const plan = await prepareNativeProof(preparation, prepare);
  let commands: readonly HeadlessCommand[] = [], effects: HeadlessEffect[] = [];
  const saved = snapshot === undefined ? undefined : typeof snapshot === 'string' ? decodeSimSnapshotBytes(snapshot) : admitSimSnapshotBytes(snapshot);
  const combat = createNativeCombatFrame();
  const context: HeadlessRuntimeInstallation = { combat, restoring: saved !== undefined, ...(saved === undefined ? {} : { snapshot: saved }), commands: () => commands, emit: effect => { effects.push(effect); } };
  const ports = { ...plan.ports, rapier: preparation.rapier, board: HOVERBOARD };
  let installing: SimHost | undefined;
  let host: SimHost;
  try {
    if (saved === undefined) { installing = createSimHost(plan.level, ports); plan.install(installing, context); host = installing; }
    else host = restoreSimHost(plan.level, ports, saved, fresh => {
      installing = fresh; if (ports.heightAt !== undefined) fresh.setHeightQuery(ports.heightAt); plan.install(fresh, context);
    });
    if (effects.length > 0) throw new Error('Native runtime emitted gameplay effects during installation');
  } catch (error) { installing?.dispose(); throw error; }
  const lend = (input: readonly HeadlessCommand[]): void => {
    validateHeadlessCommandOwners(host,input);
    fillNativeCombatFrame(combat, input); commands = input; effects = []; };
  return {
    host, lend,
    // A recorder holds no room, and a fact is a room's.
    fact: () => undefined,
    get effects() { return effects; },
    step: input => {
      lend(input);
      let player: SimCommand | undefined;
      for (const command of input) if (command.kind === 'player') player = simPlayerCommand(command);
      host.step(leadCommands(host, player));
      if (![leadPlayer(host).position, ...[...host.entities.values()].map(entity => entity.position)].every(point => [point.x, point.y, point.z].every(Number.isFinite))) throw new Error('Nonfinite native simulation state');
    },
    proveEntries: () => {
      if (plan.proveEntries === undefined) throw new Error('Native runtime has no entry proof');
      return plan.proveEntries(host);
    },
    dispose: () => { host.dispose(); },
  };
}
/** Worker-side composition only: owns one native resident (its real SimHost, native continuation and scoped installers). */
export async function createNativeProofAdapter(preparation: HeadlessRuntimeInput, prepare: PrepareHeadlessRuntime, snapshot?: string): Promise<TickWorkerAdapter> {
  const resident = await createNativeProofResident(preparation, prepare, snapshot), { host } = resident;
  const serializer=createSimSnapshotSerializer();
  const tape=createNativeHeadlessTape(host,input=>resident.step(input),()=>resident.effects);
  let retireWalkBodies=()=>{/* No temporary walk bodies exist before preparation. */},walkPrepared=false;
  const prepareWalk=():void=>{
    if(walkPrepared)return;
    retireWalkBodies=installWalkRopeBodies(host,preparation.product);installNativeWalkBounds(host);walkPrepared=true;
  };
  return {
    step: input => { resident.step(input); },
    verbTape:plan=>{if(plan.segments.some(segment=>segment.route!==undefined||segment.frames!==undefined))prepareWalk();return tape(plan);},
    journey: plan => { if(plan.start!==undefined)prepareWalk();return runHeadlessJourney(host,input=>resident.step(input),plan); },
    commit: () => ({ tick: host.state.tick, snapshot: serializer.serialize(snapshotSimHostBytes(host)), effects: [...resident.effects] }),
    finish: () => ({ ticks: host.state.tick, lanes: 0, steps: 0 }),
    dispose: () => { try { retireWalkBodies();resident.dispose(); } finally { serializer.dispose(); } },
  };
}
