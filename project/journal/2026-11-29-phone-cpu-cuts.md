# Two phone-CPU cuts after the last byte

> Written by: Claude (opus-play30b), 2026-11-29. Meta PLAY-IN-30S TP14.

The CPU/4 profile of Pine's baked-preview first visit (`play30.mjs --profile`, mapped through the build's source maps)
is flat after the last byte: 11 s busy across home, spawn detail, shaders and the first frames, no one function over
0.5 s. Two of its rows were pure overhead. The loading card marks its step on the drop breadcrumb on every paint, and
each mark read the stored step back (a JSON parse and a valibot schema check): 0.24 s. The breadcrumb now remembers the
step it marked and reads only when the step changes. The herds' card shots took each rig's precise box through three's
per-vertex skinning (four 4x4 products a vertex); `preciseBox` makes each bone's product once and sums affine rows,
the same box to five places, 0.05 s where three took about 0.3 s.
