# Sparse scatter cells share one cluster

meta ZONE-SIZE-LIMITS ZL28 (J551: the engine draws a material once). AP33a cut every instanced props mesh of 16 or more
copies into 15.6 m cells, one InstancedMesh each, and Mossgate's scatter left most cells with 1 to 4 copies: 271
clusters over the zone, 245 instanced draws at the hollow centre on a phone, each drawn again in the shadow pass. A cell
under 8 copies now joins the mesh's one remainder cluster, which spans the tile and never thins (no copy that drew
before goes missing; a far 2 to 7 copy cell now draws all its copies, not a quarter). Replayed on Mossgate's seats:
271 clusters to 117, the worst view's 220 to 83.
