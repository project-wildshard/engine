// Generated from the JSDoc in the .mjs beside it (lane remote-qa): npx tsc --ignoreConfig <the .mjs files> --allowJs --declaration --emitDeclarationOnly
export declare const STAGING_WORKER = "wildshard-play-staging";
export declare const REMOTE_LEGS: readonly ["qualification", "zone-entry"];
/** The served file list as the workflow input carries it: sorted, newline-joined, gzip, base64 (873 paths are ~13 KB).
 * @param {readonly string[]} paths */
export declare function packPaths(paths: readonly string[]): string;
/** @param {string} packed @returns {string[]} */
export declare function unpackPaths(packed: string): string[];
/** One digest over every served file: `path NUL sha256(bytes) LF`, in path order. @param {string} dir @param {readonly string[]} paths */
export declare function treeDigest(dir: string, paths: readonly string[]): string;
/** A staging Worker version's preview URL for this id (workers.mjs `isVersionUrl`, the staging Worker only).
 * @param {string} url @param {string} id */
export declare function isStagingVersionUrl(url: string, id: string): boolean;
/**
 * The dispatch's inputs, checked before anything runs: the workflow passes them through the environment, never a shell.
 * @param {NodeJS.ProcessEnv} env
 */
export declare function readInputs(env: NodeJS.ProcessEnv): {
    leg: string;
    release: string;
    build: string;
    deployment: {
        id: string;
        url: string;
    };
    serial: number;
    digest: string;
    paths: string[];
};
/** Mirror every listed path from the version URL into `dist`, 32 at a time, three tries a file.
 * @param {{url: string, dist: string, paths: readonly string[], get?: (url: string) => Promise<Buffer>}} options */
export declare function mirror({ url, dist, paths, get }: {
    url: string;
    dist: string;
    paths: readonly string[];
    get?: (url: string) => Promise<Buffer>;
}): Promise<number>;
/** A release scratch directory `openReleaseRun` made for this lane (`<root>/tmp/<lane>/<label>-XXXXXX`).
 * @param {string} path @param {string} lane */
export declare function isScratch(path: string, lane: string): boolean;
/** Copy a scratch directory into `keep` before it goes; never the profiles or the owned certificate. @param {string} path @param {string} keep */
export declare function keepScratch(path: string, keep: string): void;
