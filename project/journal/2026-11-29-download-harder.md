# Download harder: four part lanes, landing beside the read, kept members on return

> Written by: Claude (opus-play30)

Meta PLAY-IN-30S TP11. A local phone boot of Pine (headless WebKit, 402x874 @3x, one shaped 20 MB/s 30 ms link) showed three
wastes. The shaping bucket itself ran at 13.8 MB/s (one 16 KB grain a timer turn), so every fast-link number before this was
low: it now banks 4 ms of its rate. The spawn download read two parts at a time and stopped each stream while it hashed and
kept a member, so the link sat half idle: four lanes now run largest first, a member lands beside the read, and a part a
page read waits on starts at once on a lane of its own. And a return visit fetched 23 whole parts (54 MB) the store already
held, because a page read looked only for members its own part reads had kept: it now reads the copy the download kept,
checked against the manifest. Return visit 10.5 s to 7.6 s (64 MB fetched to 9.6 MB); the first visit's link runs at
18-20 MB/s while the parts stream.
