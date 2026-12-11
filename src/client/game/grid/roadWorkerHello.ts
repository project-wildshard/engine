/** What a road worker script posts first, from its module body (roadWorkers.ts): the page then knows its script arrived. */
export const ROAD_WORKER_LOADED = '__roadWorkerLoaded';
/** the hello a road worker script posts once its module body runs */
export function isRoadWorkerLoaded(data: unknown): boolean {
  return typeof data === 'object' && data !== null && Reflect.get(data, ROAD_WORKER_LOADED) === 1;
}
/** in a road worker's module body: say the script arrived */
export function sayRoadWorkerLoaded(): void { self.postMessage({ [ROAD_WORKER_LOADED]: 1 }, { transfer: [] }); }
