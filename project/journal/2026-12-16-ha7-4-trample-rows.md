# ha7-4: the trample reads look.painted

Lane ha7-4 (Claude). HA17's declared trail read the painted grass rows from
look/post.json. HA7 (format ha7-4) gives them a home on `look/look`
(`look.painted`), so the trail reads the look's rows first and the file
after; the rows are the same object either way (engine plan/ha7-4's
`test/ha7-post.test.ts` checks the pin). A structural read: this line has no
0.118 format types. Merge after plan/ha17's line (it is based on fa06a1c9f).
