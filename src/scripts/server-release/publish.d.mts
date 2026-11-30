import type { S3Client } from '@aws-sdk/client-s3';
import type { ReleaseFile } from '../../shared/host/releaseRows.ts';

export interface PublishOptions {
  preparedFollows?: (older: string, newer: string) => boolean;
  client: S3Client;
  bucket: string;
  candidate: ReleaseFile;
  privateKey: string;
  publicKey: string;
  isAncestor: (older: string, newer: string) => boolean;
  /** Null when the candidate's packs are published; otherwise why the channel is held. */
  packsReady: (release: ReleaseFile) => Promise<string | null>;
  /** Staging only: a person-named green build; forward-only (J234). */
  align?: boolean;
}
export const RELEASE_BUCKET: 'wildshard-releases';
/** One cooked-bucket object's text, or null when it is missing. */
export type CookedRead = (key: string) => Promise<string | null>;
export function serverPacksReady(client: S3Client, bucket: string, release: ReleaseFile, items?: {client: S3Client; bucket: string}, cooked?: CookedRead): Promise<string | null>;
/** cookedPackPaths.ts `cookedKeyOwned`, written out for plain node. */
export function cookedKeyOwned(ref: {slug: string; shardVersion: string; cookVersion: string}, key: string): boolean;
export function cookedServerReady(slug: string, shardVersion: string, cook: {version: string; hash: string}, read: CookedRead): Promise<string | null>;
export function publishChannel(options: PublishOptions): Promise<{
  status: string; release: ReleaseFile; signed: string; reason?: string;
}>;
