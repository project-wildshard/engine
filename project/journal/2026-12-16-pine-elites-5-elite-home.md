# pine-elites-5: the engine reads the elites' 0.119 home

The elites' rows now have a home in the shard (format 0.119): the shared
elites row and each encounter's whole elite piece. The engine's readers
(the population family, readEliteFeature, the pages' rows) take it when it
is there and fall back to actors/elites. A test moves Pine's pinned file
home and plays its four fights both ways, tick for tick: the same. The
format patch moves to format plan/pine-elites-5 45933aaf.
