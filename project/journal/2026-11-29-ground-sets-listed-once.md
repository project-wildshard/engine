# 2026-11-29 A ground set image is listed in the copy its zone reads

Meta ZONE-SIZE-LIMITS ZL16 (J544; Jake, 11-29: "bro it needs to be under 100mb"). The cook makes two KTX2 of every
`/assets/<slug>/tex/<set>/diffuse|nor_gl|arm` image: the plain file a mesh's PBR material reads (`loadPBR`, `gpu()`)
and the unflipped `#layer` twin a texture array reads (`loadPBRArray`: a terrain's ground layers, a tree set's bark).
Every set listed both. A desktop boot of a local Pine build, recording each KTX2 key asked (`gpuFile`, now in
`__wildshard.textures().asked`), read the bark sets as layers only, the cabin, door, wall and mossy-rock sets plain only,
pine_bark and rock_ground both, and the ground sets not at all (a grid tile draws its ground from the splat blobs):
70.4 MB of the 118.7 MB of listed `tex/` copies were never read.

`texSetReads` reads which copy a zone uses from its discovery document: a set in `data.assets.groundLayers` or a boot
row's `terrain` or `trees` list is read as a layer; a set named anywhere else (`slabRock`, `data.trees.bark`, `cabins`,
`props`) plain. A copy nothing names is left out of the sets and stays published. Ground sets keep their layer twin, for
a one-shard page whose terrain is not tiled. Cook 1.27.0.

Local cooks of the pins, whole set on the wire, before and after: Pine desktop 359.4 to 308.4 MB, phone 124.5 to 112.3,
desktop entry 151.3 to 134.6, phone entry 92.2 to 80.0; Nalati desktop 259.8 to 247.8; Nine Dragon desktop 97.4 to 85.4.

Guard: `test/tex-set-reads.test.ts`.
