# HOST-AUDIT integrate-3: the 0.118 lanes after integrate-2

Lane integrate-3. Main moved (f114 landed int-0117 rebased, the Titan
page fix and v0.1.150), so `plan/int-0118` is rebased onto
origin/main (clean). The one format patch moves twice so each reader
commit typechecks: to format `plan/ha21` f17be734 (ha20 and ha21 on
the old int head) before their readers, then to format
`plan/int-0118` b1dc40ce (ha13, ha13-2, ha13-3, ha17-8, ha11-pine,
ha7-5 too) before the rest. Each lane's own patch and lockfile edit is dropped
(keep-ours driver while picking). The lock's patch hash is the
patch's sha256. 0.119 (pine-elites-5, ha15-3) stacks on a new
`plan/int-0119`. Record: meta W4-integrate.md, "integrate-3".

Second move (after ha20 and ha21): the patch is all of format
`plan/int-0118` b1dc40ce, before the ha13, ha17-8, ha11-pine and
ha7-5 readers.

Fix for ha21 (reported as ha20): `adventureRecords` held the saved
record loader's import() outside CLIENT_FEATURES, so the host ruler
refused clientPlan.ts. The loader is now an argument written in the
table; same loader, same rows.

Fix for ha17-5 and ha17-8: host-ruler-server-roots found
`brainEnvironmentLaw` and `brainHuntTrampleLaw` imported by
nativeAssemblyHosts.ts but reached by no case (only the plan-top
`prepareDeclaredEnvironment` and `prepareDeclaredHunt`, which no
host id owns). nativeAssembly.ts, which always runs those steps, now
imports the two laws and passes them in, so they are shared roots.

Fix for ha13: host-ruler.test expected clientMeadow.ts entered only
by `world.meadow`; ha13's `world.grass-field` enters it too.

Cook record: the 0.118 patch moves the cook hash (f9c4b6 to deccfd);
no cook source moved and the golden cook of both fixtures is unchanged
(6d3b86), so cook 1.42.0 records same-output (`cookVersion.ts --same`),
as f114 did for 0.117. The next train must prefill at deccfd first.
