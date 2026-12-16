# gaps-2: harness.objects moves to the shard file client

Lane gaps-2. Standing harness.objects in every play phase broke plan
tests whose context has no runtime (quest-continuation-entry). The
shard file client binds the runtime anyway, so it stands the handle
there; the plan phase is as before.
