export interface Head { instance: string; slug: string; hash: string; shardVersion?: string }
export interface Snapshot { serial: number; cells: readonly {instance: string; slug: string; hash?: string; shardVersion?: string}[] }
export interface PlacementReadyPorts {
  base: readonly {instance: string; slug: string}[];
  read: () => Promise<Snapshot>;
  ready: (head: Head) => Promise<boolean>;
  cook: (head: Head) => Promise<void>;
}
export function ensurePlacedHeads(ports: PlacementReadyPorts): Promise<{serial: number; heads: Head[]; cooked: number}>;
export function placedIndexProblem(index: unknown, want: {build: string; slug: string; hash: string}): string | null;
export function cookedIndexProblem(index: unknown, want: {slug: string; shardVersion: string; cookVersion: string; cookHash: string; hash: string}): string | null;
