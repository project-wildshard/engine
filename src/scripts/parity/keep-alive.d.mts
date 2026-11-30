export const IDLE_KEEP_ALIVE_MS: number;
export function keepIdleConnections<T extends import('node:http').Server>(server: T): T;
