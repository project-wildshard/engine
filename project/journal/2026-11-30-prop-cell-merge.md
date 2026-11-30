# Small prop merges span the whole cell

meta ZONE-SIZE-LIMITS ZL31 (J551: the engine draws a material once). AP8 merged a fine tile's plain props per material a
250 m block, so a view near a block corner drew each material up to four times. A prop material now merges over the
whole 500 m cell (`region`, DF10's grouping) until that merge holds 24k vertices; its later members merge by block.
Uncapped, Mossgate's biggest cell merge was 4.6 MB, re-sent on every tile arrival; capped, the biggest is 1.2 MB, as the
blocks were. Mossgate's hollow centre: phone 277 to 237 calls, desktop 548 to 488, 82 merged meshes to 37, same frame.
