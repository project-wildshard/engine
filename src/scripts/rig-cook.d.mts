export declare const RIG_COOK: Readonly<{version: string; hash: string}>;
export declare const RIG_SHARD_VERSION: string;
export declare function rigRef(slug: string): {slug: string; shardVersion: string; cookVersion: string; cookHash: string};
export declare function rigRelease<T extends {shards: readonly {slug: string}[]}>(body: T): T & {cook: {version: string; hash: string}};
