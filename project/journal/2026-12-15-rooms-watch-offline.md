# rooms-watch: an offline Mac is not a rooms outage

On 12-14 rooms-watch wrote that both rooms hosts were down from 15:45 UTC
and back "after 539 min down" at 00:44 UTC. The box was up 4 days,
Caddy logged nothing, and both servers ticked at 60/s on one process
throughout. The MacBook had slept with the lid shut since 06:43 Cancún;
its dark-wake reads got no answer from the rooms hosts or from Sentry.

A read where no rooms host and not Sentry answered at all is now
skipped whole (`offline()` in rooms-watch.mjs): no fails, no red, and no
back line that counts the sleep as down time. A real box outage still
shows, because Sentry answers from elsewhere.
