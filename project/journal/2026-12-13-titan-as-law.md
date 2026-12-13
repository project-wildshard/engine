# The Titan's law in AssemblyScript (titan-8)

The reference law (`titanLawReference`) is now AS too: `titanBrain.as`,
the fixture Nalati will ship. Rather than rewrite titan's ~990 lines of
projections, the brain calls them in place: their generated binding is
swapped for `titanSub.as`, a frame inside the module that the law fills
per sub-call, so every number is still Nalati's own code. The projected
states' bookkeeping (parameters, state, what each event retains) is
generated from the rows into `titanRows.as`, so no table is hand-typed.

It compiles. It doesn't run yet: the law asks for the ground under the
spear and a charging rider, and a brain row reads only fields and
random. The brain row needs a ground query before the compare can run.
