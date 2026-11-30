// Meta FAST-ENGINE-RELEASE FER15: nightly 46504160501's WebKit head of Nine Dragon Stack failed its boot on "Failed to load
// resource: The network connection was lost" for a part from nightly-heads' local pack server. Node closes an idle
// keep-alive connection after 5 s (`keepAliveTimeout`); WebKit's network stack reuses an idle connection for longer, and a
// request sent as the server closes it fails as "connection lost" (NSURLErrorNetworkConnectionLost) instead of retrying.
// A local server a browser test reads keeps idle connections open longer than the browser does.

/** How long a local test server keeps an idle keep-alive connection open (ms). */
export const IDLE_KEEP_ALIVE_MS = 120_000;

/** @template {import('node:http').Server} T @param {T} server @returns {T} the server, its idle connections kept open */
export function keepIdleConnections(server) {
  server.keepAliveTimeout = IDLE_KEEP_ALIVE_MS;
  // Node requires headersTimeout above keepAliveTimeout, or a reused connection can still close mid-request.
  server.headersTimeout = IDLE_KEEP_ALIVE_MS + 5_000;
  return server;
}
