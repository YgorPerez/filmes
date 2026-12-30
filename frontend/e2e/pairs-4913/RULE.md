Rule for #5447, fixed before measuring (2026-12-30). A = 5f2df19f0, D = A + native links, both `pnpm build`.
Sample, fixed, one look: 160 pairs of the focus tap (60 corrected + 40 direct + 60 focus only), 60 pairs of posters corrected, 40 direct.
The focus tap comes before the scenarios differ, so it is pooled.
Every launch counts. A launch that fails repeats its whole pair and is reported. The pilot does not count.
CI = 95% bootstrap over pairs, 10,000 draws. Differences are D - A.
1 gain: CI of the median paired focus difference below 0.
2 focus tail: CI of the p95 difference: upper end at most +50 ms, lower end not above 0.
3 posters, each scenario: median paired difference CI upper end at most +17 ms; p95 difference CI upper end at most +50 ms, lower end not above 0.
All met: keep. A lower end above 0: real regression, find the cause. Anything else: not conclusive, withdraw the product change.
CPU: launch waits for <=25% of the machine, up to 30 s, and records it.
Amended after the pilot, before any counted launch: the slow network starts after the focus tap, as in the check that failed (corrected 150 ms and 1.6 Mbps, direct 150 ms alone). Focus-only pairs 40, so 140 focus pairs. Four blocks, one Chrome each.
Amended after 2 launches at 100% CPU from other sessions (both thrown away): a launch starts after two readings in a row at <=25%. A pair with a failure or with a launch over 50% CPU is repeated whole, judged without its times, and counted in the report.
Ten blocks of 6 corrected, 4 direct and 4 focus pairs, each after 10 s of calm; same totals.
