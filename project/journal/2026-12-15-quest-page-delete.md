# quest-page delete: the page's plan rows go (not applied)

Lane quest-page (HOST-AUDIT HA19), the page-side delete. A quest page
installs only from its table row's entry: a `quest.composition` or
`quest.spawns` plan row is refused at admission, a composition reads
only the table's `pages` row and a spawn only the table's `spawns` row
(no page file, no runtime file). The figures test moves to a table
page row. Not applied: Pine r37 and Driftwood r26 still serve the plan
rows. It applies after a Pine upload with `questWasm` on, a Driftwood
upload with its page on a table row, the census re-run, and the server
half's delete (quest-wasm-2). The format kinds go with that delete.
