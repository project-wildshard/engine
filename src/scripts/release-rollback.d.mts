import type { ReleaseFile } from '../shared/host/releaseRows.ts';

export function targetRelease(current: ReleaseFile, target: {build: string; show: (path: string) => string; bundle: {name: string; sha256: string}}): ReleaseFile;
export function rollbackGap(input: {
  current: {engineBuild: string; saveEpoch: number};
  target: {engineBuild: string; saveEpoch: number};
  related: boolean;
  savesChanged: boolean;
  zones: string | null;
  page: string | undefined;
}): string | undefined;
export function rollbackFlips(plan: {
  channel: 'staging' | 'production';
  from: string;
  to: string;
  serial: number;
  fromBuild: string;
  toBuild: string;
  page: string;
  worker: string;
}): string[];
