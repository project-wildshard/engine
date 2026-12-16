# ha7-3: the painted ground's colour from a look material

Lane ha7-3. Nalati's ground recolour (`famTOlive`) was read only from
`look/colour-functions`. Format ha7-3 (977aea9d) gives it a home: the
`look.materials` graph of the same id with a `lowering` (locals, layout).
`groundColourFunction` reads the section first, else that material, naming
it after the painted-terrain host and taking the graph's sole param as input.

The proof is the program text: on every pin with the section, the format's
`ha7-colour-functions` fill lowers to the same function byte for byte and the
same patched fragment shader and program key. The format change rides as a
0.116.0 pnpm patch until the 0.118 pin.
