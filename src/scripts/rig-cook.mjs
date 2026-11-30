// Meta RETIRE-PACKS-BUCKET RP5 (J555): a room reads only the cooked store, at the cook its signed release names. A local rig's
// origin (`server-origin.mjs`) lays each shard's server pack out as the cook does (`shards/<slug>/common/<sha256><ext>` and an index
// at `shards/<slug>/<shardVersion>/cooks/<cookVersion>/<cookHash>/index.json`) under this one made-up cook, and a rig's release
// names it (`rigRelease`), so every local world reads the path staging's and production's rooms read.
import {createHash} from 'node:crypto';

/** The rig's cook: no real cook names this hash. */
export const RIG_COOK = Object.freeze({version: '0.0.1', hash: createHash('sha256').update('wildshard local rig cook').digest('hex')});
/** Every rig shard's version. */
export const RIG_SHARD_VERSION = '0.0.1';

/** A shard's address under the rig's cook. @param {string} slug */
export function rigRef(slug) {
  return {slug: slug.replace(/^_/u, ''), shardVersion: RIG_SHARD_VERSION, cookVersion: RIG_COOK.version, cookHash: RIG_COOK.hash};
}

/**
 * A release body for a rig's origin: it names the rig's cook and each shard at the rig's version, whatever it named before (the
 * origin holds only the rig's cook).
 * @template {{shards: readonly {slug: string}[]}} T @param {T} body
 * @returns {T & {cook: {version: string, hash: string}}}
 */
export function rigRelease(body) {
  return {...body, cook: {version: RIG_COOK.version, hash: RIG_COOK.hash}, shards: body.shards.map(row => ({...row, shardVersion: RIG_SHARD_VERSION}))};
}
