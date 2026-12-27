## Result: the measured weights pass on both seeds

One check, by the rule above, with the weights frozen above. Two users of each seed were left out for being in the fit. Values are ×100; the margin is 1.96 standard errors of the per-person differences.

| Measure                               | Decides               | Seed 30: today → new | Change           | Seed 31: today → new | Change           |
| ------------------------------------- | --------------------- | -------------------- | ---------------- | -------------------- | ---------------- |
| Lugar                                 | must get better       | 29.74 → 31.26        | **+1.52 ± 0.37** | 29.44 → 30.48        | **+1.04 ± 0.32** |
| Recall@50                             | must not get worse    | 11.33 → 12.67        | +1.34 ± 0.59     | 11.46 → 13.00        | +1.53 ± 0.65     |
| Pairs of held-out films in order      | must not get worse    | 56.36 → 57.03        | +0.67 ± 0.91     | 56.00 → 56.72        | +0.72 ± 0.86     |
| Top 5 with a Fact in favour           | must not get worse    | 99.80 → 99.78        | −0.02 ± 0.04     | 99.90 → 99.84        | −0.06 ± 0.07     |
| Pull of a strong Declarado            | at least 90% of today |                      | 100.9%           |                      | 100.8%           |
| Pull of a strong Clima                | at least 90% of today |                      | 100.4%           |                      | 100.3%           |
| Top 5 with a strong or moderate Força | shown                 | 81.62 → 71.30        | −10.32 ± 1.24    | 80.68 → 70.50        | −10.18 ± 1.25    |
| Força in order                        | shown                 | 54.26 → 54.28        | +0.02 ± 0.03     | 53.88 → 53.92        | +0.04 ± 0.09     |
| Parecença of the top 5                | shown                 | 39.21 → 40.02        | +0.82 ± 0.54     | 39.03 → 39.87        | +0.84 ± 0.55     |

By person, Lugar rises for 614 and falls for 314 on seed 30 (602 and 331 on seed 31).

## What the rule did not measure

**The top of the list becomes more alike from one person to the next.** I looked at this after the check, so it decides nothing, but whoever approves the PR should know it.

|                                                                | Seed 30: today → new         | Seed 31: today → new         |
| -------------------------------------------------------------- | ---------------------------- | ---------------------------- |
| Different films over everyone's top 5                          | 263 → 185                    | 287 → 195                    |
| People with The Shawshank Redemption in the top 5              | 33% → 63%                    | 32% → 64%                    |
| A liked film before the 20 unseen films closest to it in votes | 63.97 → 65.32 (+1.35 ± 0.47) | 64.55 → 65.94 (+1.39 ± 0.43) |

The last row says that the gain is not only fame: among equally known films, the order also gets better. But the first places lean on the best known ones, which is what #519 set out to avoid.

**A low Nota no longer counts against a film** of the same series or with the same actor, because the fit gave it 0. MovieLens users mostly rate films they expected to like, so this measure sees little of what people avoid.

## The engine

The new code was run on 20 people and compared with the formula measured here: the same 284,680 scores (largest difference 3e-16) and the same order. No read of the database changes.

**Time:** collecting the reasons took 1,796 s for seed 30 and 1,769 s for seed 31, one at a time, at low priority. The check itself took 36 s for both.
