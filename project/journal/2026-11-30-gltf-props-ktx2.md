# 2026-11-30 The cabin props read their 512 KTX2 on a phone

Meta PLAY-IN-30S TP17, J553 (Jake: "Swap"). Pine Hollow's cabin-materials crate, barrel, bucket and hatchet are product
GLBs whose JSON names twelve 1k JPG mounts by URL. three's GLTFLoader fetched each JPG while the phone list also carried
each one's 512 ASTC KTX2, which nothing read. Now a phone page on KTX2 hands every GLTFLoader a texture hook
(`gltfKtx2Textures.ts`): a glTF image with a `#gltf` row in the phone table reads that KTX2 through three's own texture
step (sampler, name, glTF orientation). The cook writes the `#gltf` row only for the images a product GLB names
(`gltfKtx2Key`) and lists the KTX2 in their place on a phone. Desktop is unchanged. A `.gltf` mount's own textures (the
fire pit) stay JPG as Jake's pick named only the four; their phone copies no longer bring an unread KTX2.

Numbers are in the commit body. Guards: `gltf-ktx2-textures.test.ts`, `gltf-ktx2-textures-phone.test.ts` and
`phone-ktx2-not-source.test.ts`.
