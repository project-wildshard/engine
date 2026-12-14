# A brain body is posed, or none (lane f114)

Written by: Claude (agent), lane f114 (HOST-AUDIT HA18).

Format 0.115 (nal-fights' b889c19b) lets an encounter brain declare `body: {kind: 'none'}`: a fight of adds only, no
cloud. Engine main read `brain.body` as always posed, so format's push gate refused 0.115 (engine did not typecheck
against it, eight reads in `encounterBrain.ts` and `openArenaBrain.ts`). Now the cloud and the pose channels come only
from a `posed` body. Typechecks against format 0.114.0 and against b889c19b; no behaviour moves on 0.114, where every
body is posed.
