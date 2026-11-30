# FER15: local test servers keep idle connections

Nightly 46504160501 (ea4cc785c) failed WebKit heads job 3 on
nine-dragon-stack's boot: "console error: Failed to load resource: The
network connection was lost" for `assets/spawn/parts/26b3050dac07c0d4.pack.br`,
read from nightly-heads' own pack server on 127.0.0.1. Nine's cook had
just taken 1273 s, and the other five heads in that job passed.

Node closes an idle keep-alive connection after 5 s, plus its 1 s
buffer (`keepAliveTimeout`, `keepAliveTimeoutBuffer`). WebKit's network
stack keeps idle connections longer. When it sends a request on one just
as Node closes it, the request fails as "connection lost"
(NSURLErrorNetworkConnectionLost) rather than being retried. A boot that
reads parts in bursts with pauses between them is the shape that meets
this. A local check showed a plain Node server dropping a 7 s idle
socket.

`parity/keep-alive.mjs` `keepIdleConnections` keeps idle connections
open for 120 s (headersTimeout 125 s, which Node needs above the
keep-alive). It now wraps nightly-heads' pack server and the preview
server, which serves the build to the same WebKit pages.

The same nightly's WebKit heads job 1 was cancelled at Pine (now in a
job of its own, e92438f9a). Before that,
open-plot-mosslight-ruins' arrival boot sat 150 s on the loading card
with its clock at 00:00.0 and no app. That means the index script took
the tap, but the clock script's later `timeOrigin` read no longer
matched it: the WebKit drift that 5bc65e47e fixed. No new code for it.

Guard: test/test-server-keep-alive.test.ts.
